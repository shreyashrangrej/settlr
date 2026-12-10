import { ConvexError, v } from 'convex/values'

import { shiftMonth } from '@settlr/shared/format'
import { FAMILY_NAME_MAX, MAX_FAMILY_MEMBERS } from '@settlr/shared/schemas'
import { internal } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import { internalMutation, mutation, query, type QueryCtx } from './_generated/server'
import { requireUser } from './lib/auth'
import { familyMembers, memberTag } from './lib/family'
import * as input from './lib/input'
import { requirePro } from './lib/plan'
import { familyRelation } from './lib/validators'
import { expenseView, summarize } from './personal'

// Family members (Settlr Pro): the people you pay for, like a parent or a
// child. An expense for one is a personal expense with `familyMemberId`:
// it's your money and counts in your personal spending and budget, but you
// can see what each of them cost you. Nothing is split and they don't
// need an account. Adding members (and putting expenses on them) needs
// Pro; renaming, removing and reading stay free, so a downgrade strands
// nothing.

// Enough for any realistic month for one person.
const MAX_PER_MONTH = 1000

async function expensesFor(ctx: QueryCtx, memberId: Id<'familyMembers'>, month: string) {
  return await ctx.db
    .query('personalExpenses')
    .withIndex('by_familyMemberId_and_date', (q) =>
      q
        .eq('familyMemberId', memberId)
        .gte('date', `${month}-01`)
        .lt('date', `${shiftMonth(month, 1)}-01`),
    )
    .order('desc')
    .take(MAX_PER_MONTH + 1)
}

/** The caller's family members, by name. */
export const list = query({
  args: {},
  handler: async (ctx) => {
    const { userId } = await requireUser(ctx)
    return (await familyMembers(ctx, userId)).map(memberTag)
  },
})

/**
 * Each family member with what you spent on them in `month` (per currency,
 * biggest first) and how many expenses, plus the family's total.
 */
export const overview = query({
  args: { month: v.string() },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const month = input.isoMonth(args.month)
    const members = await familyMembers(ctx, userId)
    const perMember = await Promise.all(
      members.map((member) =>
        expensesFor(ctx, member._id, month).then((items) => ({
          member,
          items: items.slice(0, MAX_PER_MONTH),
        })),
      ),
    )
    const all: Array<Doc<'personalExpenses'>> = []
    const rows = perMember.map(({ member, items }) => {
      all.push(...items)
      return { ...memberTag(member), count: items.length, totals: summarize(items).totals }
    })
    return { month, members: rows, totals: summarize(all).totals, count: all.length }
  },
})

/**
 * One family member and what you spent on them in `month`, shaped like
 * `personal.month`; null if they're missing or not yours.
 */
export const member = query({
  args: { memberId: v.string(), month: v.string() },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const id = ctx.db.normalizeId('familyMembers', args.memberId)
    const row = id ? await ctx.db.get('familyMembers', id) : null
    if (!row || row.userId !== userId) return null
    const month = input.isoMonth(args.month)
    const rows = await expensesFor(ctx, row._id, month)
    const items = rows.slice(0, MAX_PER_MONTH)
    // Every returned expense has `familyMemberId === row._id`, so we already
    // have the member tag without scanning the full `familyMembers` table.
    const tag = memberTag(row)
    const members = new Map<string, typeof tag>([[row._id, tag]])
    return {
      member: tag,
      month,
      items: items.map((e) => expenseView(e, members)),
      truncated: rows.length > MAX_PER_MONTH,
      ...summarize(items),
    }
  },
})

const fields = { name: v.string(), relation: familyRelation }

async function checkedName(
  ctx: QueryCtx,
  userId: string,
  name: string,
  self?: Id<'familyMembers'>,
) {
  const trimmed = input.text(name, 'Name', FAMILY_NAME_MAX)
  const mine = await familyMembers(ctx, userId)
  const same = (other: string) => other.localeCompare(trimmed, 'en', { sensitivity: 'base' }) === 0
  if (mine.some((m) => m._id !== self && same(m.name))) {
    throw new ConvexError(`You already have a family member called ${trimmed}.`)
  }
  return { name: trimmed, count: mine.length }
}

export const create = mutation({
  args: fields,
  handler: async (ctx, args): Promise<Id<'familyMembers'>> => {
    const { userId } = await requireUser(ctx)
    await requirePro(ctx, userId, 'Family members are')
    const { name, count } = await checkedName(ctx, userId, args.name)
    if (count >= MAX_FAMILY_MEMBERS) {
      throw new ConvexError(`You can add up to ${MAX_FAMILY_MEMBERS} family members.`)
    }
    return await ctx.db.insert('familyMembers', { userId, name, relation: args.relation })
  },
})

async function requireMember(ctx: QueryCtx, userId: string, memberId: Id<'familyMembers'>) {
  const row = await ctx.db.get('familyMembers', memberId)
  if (!row || row.userId !== userId) throw new ConvexError('That family member doesn’t exist.')
  return row
}

/** Renames a family member or changes who they are to you. Free. */
export const update = mutation({
  args: { memberId: v.id('familyMembers'), ...fields },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const row = await requireMember(ctx, userId, args.memberId)
    const { name } = await checkedName(ctx, userId, args.name, row._id)
    await ctx.db.patch('familyMembers', row._id, { name, relation: args.relation })
    return null
  },
})

/**
 * Removes a family member. Their expenses stay, as your own (and so do
 * repeating ones); they're untagged in the background (`unlink`). Free.
 */
export const remove = mutation({
  args: { memberId: v.id('familyMembers') },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const row = await requireMember(ctx, userId, args.memberId)
    await ctx.db.delete('familyMembers', row._id)
    await ctx.scheduler.runAfter(0, internal.family.unlink, {
      memberId: row._id,
      table: 0,
      cursor: null,
    })
    return null
  },
})

// The tables whose rows can point at a family member. (The trash checks
// on restore.)
const TABLES = ['personalExpenses', 'recurring'] as const
const BATCH = 200

/** Takes a removed family member off their expenses, a page at a time. */
export const unlink = internalMutation({
  args: {
    memberId: v.id('familyMembers'),
    table: v.number(),
    cursor: v.union(v.string(), v.null()),
  },
  handler: async (ctx, args) => {
    const name = TABLES[args.table]
    if (!name) return null
    const page =
      name === 'personalExpenses'
        ? await ctx.db
            .query('personalExpenses')
            .withIndex('by_familyMemberId_and_date', (q) => q.eq('familyMemberId', args.memberId))
            .paginate({ numItems: BATCH, cursor: args.cursor })
        : await ctx.db
            .query('recurring')
            .withIndex('by_familyMemberId', (q) => q.eq('familyMemberId', args.memberId))
            .paginate({ numItems: BATCH, cursor: args.cursor })
    for (const doc of page.page) {
      await ctx.db.patch(name, doc._id, { familyMemberId: undefined })
    }
    await ctx.scheduler.runAfter(0, internal.family.unlink, {
      memberId: args.memberId,
      ...(page.isDone
        ? { table: args.table + 1, cursor: null }
        : { table: args.table, cursor: page.continueCursor }),
    })
    return null
  },
})
