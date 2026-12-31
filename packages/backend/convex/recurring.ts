import { ConvexError, v } from 'convex/values'

import { internal } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from './_generated/server'
import { record, requireFriend, checkSplit } from './friends'
import { checkExpense, insertGroupExpense, requireGroup, viewerMemberId } from './groups'
import { requireUser } from './lib/auth'
import { bankAccountArg, moveBalances, paidFrom } from './lib/banks'
import { requirePro } from './lib/plan'
import * as input from './lib/input'
import { categoryFields, customCategoryArg } from './lib/categories'
import { familyField, familyMemberArg } from './lib/family'
import { category, currency, frequency, paymentMethodArg } from './lib/validators'

// Recurring expenses (rent, subscriptions): a template that a daily cron
// turns into a real expense on each due date, as the person who set it up.

const MAX_RECURRING = 100
type Frequency = Doc<'recurring'>['frequency']

function daysIn(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

/** The due date after `date`, keeping the anchor day where the month has it. */
export function advance(date: string, freq: Frequency, anchorDay: number) {
  const [y, m, d] = date.split('-').map(Number)
  if (freq === 'weekly') {
    return new Date(Date.UTC(y, m - 1, d + 7)).toISOString().slice(0, 10)
  }
  const months = freq === 'monthly' ? 1 : 12
  const total = y * 12 + (m - 1) + months
  const year = Math.floor(total / 12)
  const month = (total % 12) + 1
  const day = Math.min(anchorDay, daysIn(year, month))
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function todayUtc() {
  return new Date().toISOString().slice(0, 10)
}

/** Your recurring expenses, soonest first, with what they're with. */
export const list = query({
  args: {},
  handler: async (ctx) => {
    const { userId } = await requireUser(ctx)
    const rows = await ctx.db
      .query('recurring')
      .withIndex('by_userId', (q) => q.eq('userId', userId))
      .take(MAX_RECURRING)
    const friendIds = [
      ...new Set(rows.flatMap((r) => (r.friendId ? [r.friendId] : []))),
    ]
    const groupIds = [
      ...new Set(rows.flatMap((r) => (!r.friendId && r.groupId ? [r.groupId] : []))),
    ]
    const memberIds = [
      ...new Set(
        rows.flatMap((r) =>
          !r.friendId && !r.groupId && r.familyMemberId ? [r.familyMemberId] : [],
        ),
      ),
    ]
    const [friendDocs, groupDocs, memberDocs] = await Promise.all([
      Promise.all(friendIds.map((id) => ctx.db.get('friends', id))),
      Promise.all(groupIds.map((id) => ctx.db.get('groups', id))),
      Promise.all(memberIds.map((id) => ctx.db.get('familyMembers', id))),
    ])
    const friendsById = new Map(
      friendDocs.filter((f) => f !== null).map((f) => [f._id, f]),
    )
    const groupsById = new Map(
      groupDocs.filter((g) => g !== null).map((g) => [g._id, g]),
    )
    const membersById = new Map(
      memberDocs.filter((m) => m !== null).map((m) => [m._id, m]),
    )
    const out = rows.map((r) => {
      let where: string | null = null
      let href = '/personal'
      const member = r.familyMemberId ? membersById.get(r.familyMemberId) : undefined
      if (r.friendId) {
        where = friendsById.get(r.friendId)?.name ?? 'A removed friend'
        href = `/friends/${r.friendId}`
      } else if (r.groupId) {
        where = groupsById.get(r.groupId)?.name ?? 'A deleted group'
        href = `/groups/${r.groupId}`
      } else if (member) {
        where = `For ${member.name}`
        href = `/family/${member._id}`
      }
      return {
        id: r._id,
        kind: r.kind,
        description: r.description,
        amountCents: r.amountCents,
        currency: r.currency,
        category: r.category,
        customCategory: r.customCategory ?? null,
        frequency: r.frequency,
        nextDate: r.nextDate,
        paused: r.paused,
        paymentMethod: r.paymentMethod ?? null,
        bankAccountId: r.bankAccountId ?? null,
        where,
        href,
        // What the edit form starts from.
        friendId: r.friendId ?? null,
        groupId: r.groupId ?? null,
        familyMember: member ? { id: member._id, name: member.name } : null,
        paidBy: r.paidBy ?? null,
        split: r.split ?? null,
        splitAmong: r.splitAmong ?? null,
      }
    })
    return out.sort((a, b) => a.nextDate.localeCompare(b.nextDate))
  },
})

/** What's due from `today` up to `days` ahead (the dashboard's Upcoming bills). */
export const upcoming = query({
  args: { today: v.string(), days: v.number() },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const today = input.isoDate(args.today)
    const until = new Date(`${today}T00:00:00Z`)
    until.setUTCDate(until.getUTCDate() + Math.min(Math.max(args.days, 1), 90))
    const end = until.toISOString().slice(0, 10)
    const rows = await ctx.db
      .query('recurring')
      .withIndex('by_userId', (q) => q.eq('userId', userId))
      .take(MAX_RECURRING)
    return rows
      .filter((r) => !r.paused && r.nextDate <= end)
      .sort((a, b) => a.nextDate.localeCompare(b.nextDate))
      .map((r) => ({
        id: r._id,
        description: r.description,
        amountCents: r.amountCents,
        currency: r.currency,
        category: r.category,
        customCategory: r.customCategory ?? null,
        nextDate: r.nextDate,
        frequency: r.frequency,
      }))
  },
})

type NewRecurring = Omit<Doc<'recurring'>, '_id' | '_creationTime'>

/** Whether the one who set it up is the one who pays it. */
async function paysIt(ctx: QueryCtx, row: NewRecurring) {
  if (row.kind === 'personal') return true
  if (row.kind === 'friend') return row.paidBy !== 'friend'
  const group = row.groupId ? await ctx.db.get('groups', row.groupId) : null
  return group !== null && viewerMemberId(group, row.userId) === row.paidBy
}

// The bank account to save on `row`, which has the one it had.
async function bankFor(ctx: QueryCtx, row: NewRecurring, arg: Id<'bankAccounts'> | null | undefined) {
  const opts = { payer: await paysIt(ctx, row), existing: { bankAccountId: row.bankAccountId } }
  return (await paidFrom(ctx, row.userId, arg, row.paymentMethod, row, opts)).bankAccountId
}

// Who pays it and how it's shared, checked against the friend or group as
// they are now (a group's is always in the group's currency).
async function friendFields(
  ctx: QueryCtx,
  userId: string,
  friendId: Id<'friends'> | undefined,
  args: { paidBy?: string; split?: 'equal' | 'full' },
) {
  if (!friendId) throw new ConvexError('Pick a friend.')
  const friend = await requireFriend(ctx, userId, friendId)
  if (args.paidBy !== 'me' && args.paidBy !== 'friend') throw new ConvexError('Say who pays it.')
  return { friendId: friend._id, paidBy: args.paidBy, split: args.split ?? ('equal' as const) }
}

async function groupFields(
  ctx: QueryCtx,
  userId: string,
  groupId: Id<'groups'> | undefined,
  args: Pick<Doc<'recurring'>, 'description' | 'amountCents' | 'category' | 'paidBy' | 'splitAmong'> & {
    date: string
  },
) {
  if (!groupId) throw new ConvexError('Pick a group.')
  const group = await requireGroup(ctx, userId, groupId)
  const { paidBy, splitAmong } = checkExpense(group, {
    description: args.description,
    amountCents: args.amountCents,
    paidBy: args.paidBy ?? '',
    splitAmong: args.splitAmong ?? group.members.map((m) => m.id),
    category: args.category,
    date: args.date,
  })
  return { currency: group.currency, groupId: group._id, paidBy, splitAmong }
}

export const create = mutation({
  args: {
    kind: v.union(v.literal('personal'), v.literal('friend'), v.literal('group')),
    friendId: v.optional(v.id('friends')),
    groupId: v.optional(v.id('groups')),
    description: v.string(),
    amountCents: v.number(),
    currency,
    category,
    customCategoryId: customCategoryArg,
    paidBy: v.optional(v.string()),
    split: v.optional(v.union(v.literal('equal'), v.literal('full'))),
    splitAmong: v.optional(v.array(v.string())),
    // Personal: a family member it's for (Pro, like all of this).
    familyMemberId: v.optional(v.id('familyMembers')),
    // How each one is paid (cash, UPI, card), copied onto every expense.
    paymentMethod: paymentMethodArg,
    // Paid by you, by UPI: the bank account each one comes from.
    bankAccountId: bankAccountArg,
    frequency,
    startDate: v.string(),
  },
  handler: async (ctx, args): Promise<Id<'recurring'>> => {
    const me = await requireUser(ctx)
    // Ones made before a downgrade keep running; new ones need Pro.
    await requirePro(ctx, me.userId, 'Recurring expenses are')
    const existing = await ctx.db
      .query('recurring')
      .withIndex('by_userId', (q) => q.eq('userId', me.userId))
      .take(MAX_RECURRING)
    if (existing.length >= MAX_RECURRING) {
      throw new ConvexError(`You can have up to ${MAX_RECURRING} recurring expenses.`)
    }
    const startDate = input.isoDate(args.startDate)
    const base = {
      userId: me.userId,
      userName: me.name,
      kind: args.kind,
      description: input.text(args.description, 'Description', 80),
      amountCents: input.amount(args.amountCents),
      currency: args.currency,
      ...(await categoryFields(ctx, me.userId, args)),
      paymentMethod: args.bankAccountId ? 'upi' : input.paymentMethod(args.paymentMethod),
      frequency: args.frequency,
      anchorDay: Number(startDate.slice(8, 10)),
      nextDate: startDate,
      paused: false,
    }
    let row: NewRecurring
    if (args.kind === 'personal') {
      row = { ...base, familyMemberId: await familyField(ctx, me.userId, args.familyMemberId) }
    } else if (args.kind === 'friend') {
      row = { ...base, ...(await friendFields(ctx, me.userId, args.friendId, args)) }
    } else {
      row = {
        ...base,
        ...(await groupFields(ctx, me.userId, args.groupId, {
          ...base,
          paidBy: args.paidBy,
          splitAmong: args.splitAmong,
          date: startDate,
        })),
      }
    }
    row.bankAccountId = await bankFor(ctx, row, args.bankAccountId)
    const id = await ctx.db.insert('recurring', row)
    // If it's due today (or earlier), add it now rather than tomorrow.
    if (startDate <= todayUtc()) {
      await ctx.scheduler.runAfter(0, internal.recurring.processDue, {})
    }
    return id
  },
})

// More than nine years of a weekly one.
const MAX_RETAGGED = 500

/**
 * Puts a new "Paid with" on the expenses `row` already added (the latest
 * MAX_RETAGGED). Left alone: one whose tag was changed by hand, one on a
 * credit card (it's on that card's bill) or paid from a bank account (it's
 * off its balance), and one somebody other than `paidBy` paid, since the
 * tag is how the payer paid.
 */
async function retagAdded(
  ctx: MutationCtx,
  row: Doc<'recurring'>,
  paidBy: string | undefined,
  paymentMethod: Doc<'recurring'>['paymentMethod'],
) {
  const follows = (e: Pick<Doc<'personalExpenses'>, 'paymentMethod' | 'creditCardId' | 'bankAccountId'>) =>
    e.paymentMethod === row.paymentMethod && !e.creditCardId && !e.bankAccountId
  if (row.kind === 'personal') {
    const added = await ctx.db
      .query('personalExpenses')
      .withIndex('by_recurringId', (q) => q.eq('recurringId', row._id))
      .order('desc')
      .take(MAX_RETAGGED)
    for (const e of added) if (follows(e)) await ctx.db.patch('personalExpenses', e._id, { paymentMethod })
  } else if (row.kind === 'group') {
    const added = await ctx.db
      .query('groupExpenses')
      .withIndex('by_recurringId', (q) => q.eq('recurringId', row._id))
      .order('desc')
      .take(MAX_RETAGGED)
    for (const e of added) {
      if (e.paidBy === paidBy && follows(e)) await ctx.db.patch('groupExpenses', e._id, { paymentMethod })
    }
  } else {
    // A linked friend's copies are in here too; they change with yours.
    const added = await ctx.db
      .query('friendEntries')
      .withIndex('by_recurringId', (q) => q.eq('recurringId', row._id))
      .order('desc')
      .take(2 * MAX_RETAGGED)
    for (const e of added) {
      if (e.kind !== 'expense' || e.userId !== row.userId || e.paidBy !== paidBy || !follows(e)) continue
      const twin = e.mirrorId ? await ctx.db.get('friendEntries', e.mirrorId) : null
      if (twin?.kind === 'expense' && twin.mirrorId === e._id) {
        if (twin.creditCardId || twin.bankAccountId) continue
        await ctx.db.patch('friendEntries', twin._id, { paymentMethod })
      }
      await ctx.db.patch('friendEntries', e._id, { paymentMethod })
    }
  }
}

/**
 * Changes what's added from the next date on; expenses it already added
 * stay as they are, except for how they were paid (`retagAdded`). Where it goes (you, a friend, a group) can't change.
 * Free, like editing anything made before a downgrade.
 */
export const update = mutation({
  args: {
    recurringId: v.id('recurring'),
    description: v.string(),
    amountCents: v.number(),
    // A group's stays the group's.
    currency,
    category,
    customCategoryId: customCategoryArg,
    // Who pays and shares it; left out, they stay.
    paidBy: v.optional(v.string()),
    split: v.optional(v.union(v.literal('equal'), v.literal('full'))),
    splitAmong: v.optional(v.array(v.string())),
    familyMemberId: familyMemberArg,
    paymentMethod: paymentMethodArg,
    // Left out keeps it. What it already added stays as it was.
    bankAccountId: bankAccountArg,
    frequency,
    // Only when it's being moved: the daily job may have moved it on since
    // the form opened, and sending the old date back would add it twice.
    nextDate: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const row = await ctx.db.get('recurring', args.recurringId)
    if (!row || row.userId !== userId) throw new ConvexError('That recurring expense is gone.')

    const nextDate = args.nextDate === undefined ? row.nextDate : input.isoDate(args.nextDate)
    const moved = nextDate !== row.nextDate
    // An earlier date would add what's already been added. A day's leeway,
    // since it can still be yesterday (UTC) where you are.
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
    if (moved && nextDate < yesterday) throw new ConvexError('Pick today or a later date.')

    const base = {
      description: input.text(args.description, 'Description', 80),
      amountCents: input.amount(args.amountCents),
      currency: args.currency,
      ...(await categoryFields(ctx, userId, args, row)),
      paymentMethod: args.bankAccountId
        ? ('upi' as const)
        : input.paymentMethod(args.paymentMethod, row.paymentMethod),
      frequency: args.frequency,
      nextDate,
      // Keeps the 31st through a shorter month, unless the date was moved.
      // A weekly one's is from the day it was set up, not from where it is now.
      anchorDay: moved || row.frequency === 'weekly' ? Number(nextDate.slice(8, 10)) : row.anchorDay,
    }
    const paidBy = args.paidBy ?? row.paidBy
    let fields: Partial<NewRecurring>
    if (row.kind === 'personal') {
      fields = { familyMemberId: await familyField(ctx, userId, args.familyMemberId, row.familyMemberId) }
    } else if (row.kind === 'friend') {
      const split = args.split ?? row.split
      fields = await friendFields(ctx, userId, row.friendId, { paidBy, split })
    } else {
      const splitAmong = args.splitAmong ?? row.splitAmong
      fields = await groupFields(ctx, userId, row.groupId, { ...base, paidBy, splitAmong, date: nextDate })
    }
    const next = { ...base, ...fields }
    const bankAccountId = await bankFor(ctx, { ...row, ...next }, args.bankAccountId)
    await ctx.db.patch('recurring', row._id, { ...next, bankAccountId })
    if (base.paymentMethod !== row.paymentMethod) await retagAdded(ctx, row, paidBy, base.paymentMethod)
    // Moved to today: add it now rather than tomorrow, as `create` does.
    if (!row.paused && nextDate <= todayUtc()) {
      await ctx.scheduler.runAfter(0, internal.recurring.processDue, {})
    }
    return null
  },
})

export const setPaused = mutation({
  args: { recurringId: v.id('recurring'), paused: v.boolean() },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const row = await ctx.db.get('recurring', args.recurringId)
    if (!row || row.userId !== userId) throw new ConvexError('That recurring expense is gone.')
    let nextDate = row.nextDate
    // Resuming skips the dates missed while paused.
    if (!args.paused) {
      const today = todayUtc()
      while (nextDate < today) nextDate = advance(nextDate, row.frequency, row.anchorDay)
    }
    await ctx.db.patch('recurring', row._id, { paused: args.paused, nextDate })
    return null
  },
})

export const remove = mutation({
  args: { recurringId: v.id('recurring') },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const row = await ctx.db.get('recurring', args.recurringId)
    if (!row || row.userId !== userId) return null
    await ctx.db.delete('recurring', row._id)
    return null
  },
})

// Adds one occurrence. Returns false when its friend or group is gone.
async function addOccurrence(ctx: MutationCtx, row: Doc<'recurring'>, date: string) {
  const me = { userId: row.userId, name: row.userName, email: '' }
  const common = {
    description: row.description,
    amountCents: row.amountCents,
    category: row.category,
    date,
    recurringId: row._id,
    paymentMethod: row.paymentMethod,
  }
  // Nothing if the bank account has been removed, or it can't pay this any more.
  const fromBank = await paidFrom(ctx, row.userId, undefined, row.paymentMethod, row, {
    payer: await paysIt(ctx, row),
    existing: row,
  })
  const customCategory = row.customCategory
  if (row.kind === 'personal') {
    await ctx.db.insert('personalExpenses', {
      userId: row.userId,
      currency: row.currency,
      ...common,
      ...fromBank,
      customCategory,
      familyMemberId: row.familyMemberId,
    })
    await moveBalances(ctx, null, { ...fromBank, owner: row.userId })
    return true
  }
  if (row.kind === 'friend') {
    const friend = row.friendId
      ? await requireFriend(ctx, row.userId, row.friendId).catch(() => null)
      : null
    if (!friend) return false
    await record(ctx, me, friend, {
      kind: 'expense',
      userId: row.userId,
      friendId: friend._id,
      currency: row.currency,
      paidBy: row.paidBy === 'friend' ? 'friend' : 'me',
      ...common,
      ...fromBank,
      customCategory,
      ...checkSplit({ amountCents: row.amountCents, split: row.split ?? 'equal' }),
    })
    return true
  }
  const group = row.groupId
    ? await requireGroup(ctx, row.userId, row.groupId).catch(() => null)
    : null
  if (!group) return false
  const ids = new Set(group.members.map((m) => m.id))
  const splitAmong = (row.splitAmong ?? []).filter((id) => ids.has(id))
  if (!row.paidBy || !ids.has(row.paidBy) || splitAmong.length === 0) return false
  const checked = checkExpense(group, { ...common, paidBy: row.paidBy, splitAmong })
  await insertGroupExpense(ctx, me, group, {
    ...checked,
    customCategory,
    recurringId: row._id,
    paymentMethod: row.paymentMethod,
    ...fromBank,
  })
  return true
}

/** Adds every recurring expense that's due (the daily cron, and after create). */
export const processDue = internalMutation({
  args: {},
  handler: async (ctx) => {
    const today = todayUtc()
    const due = await ctx.db
      .query('recurring')
      .withIndex('by_paused_and_nextDate', (q) => q.eq('paused', false).lte('nextDate', today))
      .take(50)
    for (const row of due) {
      let next = row.nextDate
      let ok = true
      // Catch up on anything missed, at most a year of weekly ones.
      for (let i = 0; i < 53 && next <= today && ok; i++) {
        ok = await addOccurrence(ctx, row, next)
        if (ok) next = advance(next, row.frequency, row.anchorDay)
      }
      await ctx.db.patch('recurring', row._id, ok ? { nextDate: next } : { paused: true })
    }
    if (due.length === 50) await ctx.scheduler.runAfter(0, internal.recurring.processDue, {})
    return null
  },
})
