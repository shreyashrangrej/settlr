import { ConvexError, v } from 'convex/values'

import { BANK_NAME_MAX, MAX_BALANCE_CENTS, MAX_BANK_ACCOUNTS } from '@settlr/shared/banks'
import { internal } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import { internalMutation, mutation, query, type QueryCtx } from './_generated/server'
import { payerUserId } from './groups'
import { requireUser } from './lib/auth'
import { banksOf } from './lib/banks'
import * as input from './lib/input'
import { currency, type CustomCategorySnapshot } from './lib/validators'

// Bank accounts: each has a balance you set, and what you pay by UPI from
// one comes off it: expenses you paid (personal, with a friend, in a group)
// and settle-up payments you made. The whole amount comes off, not your
// share, whatever its date. `lib/banks.ts` moves the balance, in the same
// mutation that writes the expense; here are the accounts themselves.
// Deleting an expense puts its amount back; deleting a whole group or
// friend doesn't, since that money was spent. Bank accounts are free.

/** An account as pickers and pages show it. */
function bankView(bank: Doc<'bankAccounts'>) {
  return {
    id: bank._id,
    name: bank.name,
    last4: bank.last4 ?? null,
    currency: bank.currency,
    balanceCents: bank.balanceCents,
  }
}

/** Your accounts and their balances, by name. */
export const mine = query({
  args: {},
  handler: async (ctx) => {
    const { userId } = await requireUser(ctx)
    return (await banksOf(ctx, userId)).map(bankView)
  },
})

/** Something paid from an account; `cents` is what came off its balance. */
type ActivityItem = {
  /** Unique across sources, e.g. `group:<id>`. */
  key: string
  kind: 'expense' | 'payment'
  source: 'personal' | 'friend' | 'group'
  id: string
  description: string
  category: Doc<'personalExpenses'>['category'] | null
  customCategory: CustomCategorySnapshot | null
  date: string
  cents: number
  /** The friend or group it's with (null for personal). */
  where: { id: string; name: string } | null
  _creationTime: number
}

/**
 * One account and the latest things paid from it, newest first, as a "show
 * more" list. Null if the account is missing or not yours.
 */
export const activity = query({
  args: { bankId: v.string(), limit: v.number() },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const id = ctx.db.normalizeId('bankAccounts', args.bankId)
    const bank = id ? await ctx.db.get('bankAccounts', id) : null
    if (!bank || bank.userId !== userId) return null
    const limit = input.listLimit(args.limit)
    const [personal, entries, expenses, payments] = await Promise.all([
      ctx.db
        .query('personalExpenses')
        .withIndex('by_bankAccountId_and_date', (q) => q.eq('bankAccountId', bank._id))
        .order('desc')
        .take(limit + 1),
      ctx.db
        .query('friendEntries')
        .withIndex('by_bankAccountId_and_date', (q) => q.eq('bankAccountId', bank._id))
        .order('desc')
        .take(limit + 1),
      ctx.db
        .query('groupExpenses')
        .withIndex('by_bankAccountId_and_date', (q) => q.eq('bankAccountId', bank._id))
        .order('desc')
        .take(limit + 1),
      ctx.db
        .query('groupPayments')
        .withIndex('by_bankAccountId_and_date', (q) => q.eq('bankAccountId', bank._id))
        .order('desc')
        .take(limit + 1),
    ])
    const friendIds = [...new Set(entries.map((e) => e.friendId))]
    const groupIds = [...new Set([...expenses, ...payments].map((e) => e.groupId))]
    const [friendDocs, groupDocs] = await Promise.all([
      Promise.all(friendIds.map((friendId) => ctx.db.get('friends', friendId))),
      Promise.all(groupIds.map((groupId) => ctx.db.get('groups', groupId))),
    ])
    const friends = new Map(friendDocs.flatMap((f) => (f ? [[f._id, f] as const] : [])))
    const groups = new Map(groupDocs.flatMap((g) => (g ? [[g._id, g] as const] : [])))
    // Someone who was taken out of a group can't see into it any more.
    const mineIn = (groupId: Id<'groups'>, paidBy: string) => {
      const group = groups.get(groupId)
      return group && payerUserId(group, paidBy) === userId ? group : null
    }

    const base = (e: { date: string; bankCents?: number; _id: string; _creationTime: number }) => ({
      id: e._id,
      date: e.date,
      cents: e.bankCents ?? 0,
      _creationTime: e._creationTime,
    })
    const payment = (to: string) => ({
      kind: 'payment' as const,
      description: `You paid ${to}`,
      category: null,
      customCategory: null,
    })
    const spent = (e: Pick<Doc<'personalExpenses'>, 'description' | 'category' | 'customCategory'>) => ({
      kind: 'expense' as const,
      description: e.description,
      category: e.category,
      customCategory: e.customCategory ?? null,
    })
    const items: Array<ActivityItem> = [
      ...personal.map((e) => ({
        key: `personal:${e._id}`,
        source: 'personal' as const,
        where: null,
        ...base(e),
        ...spent(e),
      })),
      ...entries.flatMap((e) => {
        const friend = friends.get(e.friendId)
        if (!friend) return []
        return {
          key: `friend:${e._id}`,
          source: 'friend' as const,
          where: { id: friend._id, name: friend.name },
          ...base(e),
          ...(e.kind === 'expense' ? spent(e) : payment(friend.name)),
        }
      }),
      ...expenses.flatMap((e) => {
        const group = mineIn(e.groupId, e.paidBy)
        if (!group) return []
        return {
          key: `group:${e._id}`,
          source: 'group' as const,
          where: { id: group._id, name: group.name },
          ...base(e),
          ...spent(e),
        }
      }),
      ...payments.flatMap((p) => {
        const group = mineIn(p.groupId, p.from)
        if (!group) return []
        const to = group.members.find((m) => m.id === p.to)?.name ?? 'someone'
        return {
          key: `group-payment:${p._id}`,
          source: 'group' as const,
          where: { id: group._id, name: group.name },
          ...base(p),
          ...payment(to),
        }
      }),
    ].sort((a, b) => b.date.localeCompare(a.date) || b._creationTime - a._creationTime)
    return {
      bank: bankView(bank),
      items: items.slice(0, limit).map(({ _creationTime: _, ...item }) => item),
      hasMore:
        items.length > limit ||
        [personal, entries, expenses, payments].some((rows) => rows.length > limit),
    }
  },
})

function balance(cents: number) {
  if (!Number.isInteger(cents) || Math.abs(cents) > MAX_BALANCE_CENTS) {
    throw new ConvexError('Enter a valid balance.')
  }
  return cents
}

// An account's name and digits, checked, and how many accounts you have.
async function checked(
  ctx: QueryCtx,
  userId: string,
  args: { name: string; last4?: string },
  self?: Id<'bankAccounts'>,
) {
  const name = input.text(args.name, 'Name', BANK_NAME_MAX)
  const last4 = args.last4?.trim() || undefined
  if (last4 !== undefined && !/^\d{4}$/.test(last4)) {
    throw new ConvexError('Enter the last 4 digits of the account, or leave them out.')
  }
  const banks = await banksOf(ctx, userId)
  const taken = banks.some(
    (b) =>
      b._id !== self &&
      b.name.localeCompare(name, 'en', { sensitivity: 'base' }) === 0 &&
      (b.last4 ?? '') === (last4 ?? ''),
  )
  if (taken) throw new ConvexError(`You already have a bank account called ${name}.`)
  return { fields: { name, last4 }, count: banks.length }
}

export const create = mutation({
  args: {
    name: v.string(),
    last4: v.optional(v.string()),
    currency,
    // What's in it now; below zero is overdrawn.
    balanceCents: v.number(),
  },
  handler: async (ctx, args): Promise<Id<'bankAccounts'>> => {
    const { userId } = await requireUser(ctx)
    const { fields, count } = await checked(ctx, userId, args)
    if (count >= MAX_BANK_ACCOUNTS) {
      throw new ConvexError(`You can add up to ${MAX_BANK_ACCOUNTS} bank accounts.`)
    }
    return await ctx.db.insert('bankAccounts', {
      userId,
      ...fields,
      currency: args.currency,
      balanceCents: balance(args.balanceCents),
    })
  },
})

async function requireBank(ctx: QueryCtx, userId: string, bankId: Id<'bankAccounts'>) {
  const bank = await ctx.db.get('bankAccounts', bankId)
  if (!bank || bank.userId !== userId) throw new ConvexError('That bank account doesn’t exist.')
  return bank
}

/**
 * Renames an account or sets its balance (money came in, or it's out of step
 * with the bank). Leave the balance out unless it's being changed: something
 * may have come off it since the form opened. The currency stays.
 */
export const update = mutation({
  args: {
    bankId: v.id('bankAccounts'),
    name: v.string(),
    last4: v.optional(v.string()),
    balanceCents: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const bank = await requireBank(ctx, userId, args.bankId)
    const { fields } = await checked(ctx, userId, args, bank._id)
    await ctx.db.patch('bankAccounts', bank._id, {
      ...fields,
      ...(args.balanceCents === undefined ? {} : { balanceCents: balance(args.balanceCents) }),
    })
    return null
  },
})

/**
 * Removes an account. What was paid from it stays, still paid by UPI; it's
 * taken off it in the background (`unlink`).
 */
export const remove = mutation({
  args: { bankId: v.id('bankAccounts') },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const bank = await requireBank(ctx, userId, args.bankId)
    await ctx.db.delete('bankAccounts', bank._id)
    await ctx.scheduler.runAfter(0, internal.banks.unlink, {
      bankId: bank._id,
      table: 0,
      cursor: null,
    })
    return null
  },
})

const TABLES = ['personalExpenses', 'friendEntries', 'groupExpenses', 'groupPayments'] as const
const BATCH = 200

/** Takes a removed account off what was paid from it, a page at a time. */
export const unlink = internalMutation({
  args: {
    bankId: v.id('bankAccounts'),
    table: v.number(),
    cursor: v.union(v.string(), v.null()),
  },
  handler: async (ctx, args) => {
    const name = TABLES[args.table]
    if (!name) return null
    const page = await ctx.db
      .query(name)
      .withIndex('by_bankAccountId_and_date', (q) => q.eq('bankAccountId', args.bankId))
      .paginate({ numItems: BATCH, cursor: args.cursor })
    for (const doc of page.page) {
      await ctx.db.patch(name, doc._id, { bankAccountId: undefined, bankCents: undefined })
    }
    await ctx.scheduler.runAfter(0, internal.banks.unlink, {
      bankId: args.bankId,
      ...(page.isDone
        ? { table: args.table + 1, cursor: null }
        : { table: args.table, cursor: page.continueCursor }),
    })
    return null
  },
})
