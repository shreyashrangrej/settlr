import { v } from 'convex/values'

import { shiftMonth } from '@settlr/shared/format'
import { categoryKey, type PaymentMethod } from '@settlr/shared/schemas'
import type { Doc } from './_generated/dataModel'
import { query, type QueryCtx } from './_generated/server'
import { myGroups, viewerMemberId } from './groups'
import { requireUser } from './lib/auth'
import { memberMap } from './lib/family'
import * as input from './lib/input'
import { myFriendShare, shares } from './lib/ledger'
import { categoryFilterArg } from './lib/categoryFilter'
import type { CustomCategorySnapshot } from './lib/validators'

// Every expense you're part of in one list (the /expenses page): your
// personal expenses, expenses with friends and expenses in your groups,
// one month at a time. Settle-up payments aren't expenses, so they're left
// out. `monthItems` reads the month from each source (bounded per source);
// `budgets.monthSpending` adds up the same items.

type Currency = Doc<'personalExpenses'>['currency']
type Category = Doc<'personalExpenses'>['category']
type Source = 'group' | 'friend' | 'personal'

// Per-source read caps for one month.
const MAX_PERSONAL = 2000
const MAX_FRIEND_ENTRIES = 2000
const MAX_PER_GROUP = 500

export type MonthItem = {
  /** Unique across sources, e.g. `group:<id>`. */
  key: string
  source: Source
  id: string
  description: string
  category: Category
  customCategory: CustomCategorySnapshot | null
  date: string
  currency: Currency
  amountCents: number
  /** What it cost you: your share of the split (all of it for personal). */
  shareCents: number
  /** Who paid: 'You', a friend's or a group member's name. */
  paidBy: string
  /** Where it lives: the group or friend (null for personal). */
  where: { id: string; name: string } | null
  /** Personal: the family member it was for, if not you. */
  forMember: { id: string; name: string } | null
  hasReceipt: boolean
  tags: Array<string>
  /** How it was paid (cash, UPI, card), if that was noted. */
  paymentMethod: PaymentMethod | null
  _creationTime: number
}

/**
 * A personal expense as a `MonthItem`. `members` (the owner's family, by
 * id) names who it was for.
 */
export function personalItem(
  e: Doc<'personalExpenses'>,
  members: Map<string, { id: string; name: string }>,
): MonthItem {
  const member = e.familyMemberId ? members.get(e.familyMemberId) : undefined
  return {
    key: `personal:${e._id}`,
    source: 'personal',
    id: e._id,
    description: e.description,
    category: e.category,
    customCategory: e.customCategory ?? null,
    date: e.date,
    currency: e.currency,
    amountCents: e.amountCents,
    shareCents: e.amountCents,
    paidBy: 'You',
    where: null,
    forMember: member ? { id: member.id, name: member.name } : null,
    hasReceipt: e.receiptId !== undefined,
    tags: e.tags ?? [],
    paymentMethod: e.paymentMethod ?? null,
    _creationTime: e._creationTime,
  }
}

/** An expense with a friend as a `MonthItem`. */
export function friendItem(
  e: Extract<Doc<'friendEntries'>, { kind: 'expense' }>,
  friend: Doc<'friends'>,
): MonthItem {
  return {
    key: `friend:${e._id}`,
    source: 'friend',
    id: e._id,
    description: e.description,
    category: e.category,
    customCategory: e.customCategory ?? null,
    date: e.date,
    currency: e.currency,
    amountCents: e.amountCents,
    shareCents: myFriendShare(e),
    paidBy: e.paidBy === 'me' ? 'You' : friend.name,
    where: { id: friend._id, name: friend.name },
    forMember: null,
    hasReceipt: e.receiptId !== undefined,
    tags: e.tags ?? [],
    paymentMethod: e.paymentMethod ?? null,
    _creationTime: e._creationTime,
  }
}

/** A group expense as a `MonthItem`, seen by member `me`. */
export function groupItem(e: Doc<'groupExpenses'>, group: Doc<'groups'>, me: string): MonthItem {
  const payer = e.paidBy === me ? 'You' : group.members.find((m) => m.id === e.paidBy)?.name
  return {
    key: `group:${e._id}`,
    source: 'group',
    id: e._id,
    description: e.description,
    category: e.category,
    customCategory: e.customCategory ?? null,
    date: e.date,
    currency: group.currency,
    amountCents: e.amountCents,
    shareCents: shares(e, group.members.map((m) => m.id)).get(me) ?? 0,
    paidBy: payer ?? 'Someone',
    where: { id: group._id, name: group.name },
    forMember: null,
    hasReceipt: e.receiptId !== undefined,
    tags: e.tags ?? [],
    paymentMethod: e.paymentMethod ?? null,
    _creationTime: e._creationTime,
  }
}

/** Your expenses in `month` (YYYY-MM) from every source, with your share of each. */
export async function monthItems(ctx: QueryCtx, userId: string, month: string) {
  const from = `${month}-01`
  const to = `${shiftMonth(month, 1)}-01`
  const all: Array<MonthItem> = []
  let truncated = false

  const [personal, entries, groups] = await Promise.all([
    ctx.db
      .query('personalExpenses')
      .withIndex('by_userId_and_date', (q) =>
        q.eq('userId', userId).gte('date', from).lt('date', to),
      )
      .take(MAX_PERSONAL + 1),
    ctx.db
      .query('friendEntries')
      .withIndex('by_userId_and_date', (q) =>
        q.eq('userId', userId).gte('date', from).lt('date', to),
      )
      .take(MAX_FRIEND_ENTRIES + 1),
    myGroups(ctx, userId),
  ])

  truncated ||= personal.length > MAX_PERSONAL
  truncated ||= entries.length > MAX_FRIEND_ENTRIES
  const personalSlice = personal.slice(0, MAX_PERSONAL)
  const entriesSlice = entries.slice(0, MAX_FRIEND_ENTRIES)
  const needsFamily = personalSlice.some((e) => e.familyMemberId !== undefined)
  const friendIds = [
    ...new Set(entriesSlice.filter((e) => e.kind === 'expense').map((e) => e.friendId)),
  ]
  // Only query groups with spending recorded in `month` (maintained
  // transactionally on every group expense write in `applyGroupExpense`).
  const activeGroups = groups.flatMap((group) => {
    if (!(group.byMonth[month] > 0)) return []
    const me = viewerMemberId(group, userId)
    return me ? [{ group, me }] : []
  })

  const [members, friendDocs, groupResults] = await Promise.all([
    needsFamily
      ? memberMap(ctx, userId)
      : Promise.resolve(new Map<string, { id: string; name: string }>()),
    Promise.all(friendIds.map((id) => ctx.db.get('friends', id))),
    Promise.all(
      activeGroups.map(({ group, me }) =>
        ctx.db
          .query('groupExpenses')
          .withIndex('by_groupId_and_date', (q) =>
            q.eq('groupId', group._id).gte('date', from).lt('date', to),
          )
          .take(MAX_PER_GROUP + 1)
          .then((expenses) => ({ group, me, expenses })),
      ),
    ),
  ])

  for (const e of personalSlice) all.push(personalItem(e, members))

  const friends = new Map(
    friendDocs.filter((f) => f !== null).map((f) => [f._id, f]),
  )
  for (const e of entriesSlice) {
    const friend = friends.get(e.friendId)
    if (e.kind === 'expense' && friend) all.push(friendItem(e, friend))
  }

  for (const { group, me, expenses } of groupResults) {
    truncated ||= expenses.length > MAX_PER_GROUP
    for (const e of expenses.slice(0, MAX_PER_GROUP)) all.push(groupItem(e, group, me))
  }
  return { items: all, truncated }
}

/**
 * A month's spending (your share) per currency, split by where it was and
 * by category. `month` returns this too, so screens that already
 * show the month's expenses don't need a second subscription.
 */
export function spendingOf(items: Array<MonthItem>) {
  const field = { personal: 'personal', friend: 'friends', group: 'groups' } as const
  const totals = new Map<
    Currency,
    {
      personal: number
      friends: number
      groups: number
      // Keyed by `categoryKey`: a built-in category or a custom one's id.
      byCategory: Record<string, number>
      // The custom categories among those keys (anyone's: a group member
      // may have filed an expense under theirs).
      customCategories: Record<string, CustomCategorySnapshot>
    }
  >()
  for (const item of items) {
    if (!item.shareCents) continue
    const row = totals.get(item.currency) ?? {
      personal: 0,
      friends: 0,
      groups: 0,
      byCategory: {},
      customCategories: {},
    }
    row[field[item.source]] += item.shareCents
    const key = categoryKey(item)
    row.byCategory[key] = (row.byCategory[key] ?? 0) + item.shareCents
    if (item.customCategory) row.customCategories[key] = item.customCategory
    totals.set(item.currency, row)
  }
  return [...totals]
    .map(([currency, row]) => ({
      currency,
      ...row,
      total: row.personal + row.friends + row.groups,
    }))
    .sort((a, b) => b.total - a.total)
}

/**
 * The month's expenses across groups, friends and personal, filtered by
 * text, category and source, sorted, and cut to `limit`. The totals and the
 * by-category breakdown cover the whole month (your share), not just the
 * matches.
 */
export const month = query({
  args: {
    month: v.string(),
    q: v.string(),
    // 'all', a built-in category, or the id of one of your own.
    category: categoryFilterArg,
    source: v.union(
      v.literal('all'),
      v.literal('group'),
      v.literal('friend'),
      v.literal('personal'),
    ),
    sort: v.union(v.literal('date'), v.literal('amount')),
    order: v.union(v.literal('desc'), v.literal('asc')),
    limit: v.number(),
    // Only expenses with this tag ('' for any).
    tag: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const month = input.isoMonth(args.month)
    const limit = input.listLimit(args.limit)
    const { items: all, truncated } = await monthItems(ctx, userId, month)

    // Month totals (your share), per currency and source, and by category.
    const totals = new Map<
      Currency,
      { share: number; group: number; friend: number; personal: number; count: number }
    >()
    const byCategory = new Map<
      string,
      {
        currency: Currency
        key: string
        category: Category
        customCategory: CustomCategorySnapshot | null
        cents: number
      }
    >()
    for (const item of all) {
      const row = totals.get(item.currency) ?? {
        share: 0,
        group: 0,
        friend: 0,
        personal: 0,
        count: 0,
      }
      row.share += item.shareCents
      row[item.source] += item.shareCents
      row.count += 1
      totals.set(item.currency, row)
      if (item.shareCents > 0) {
        const category = categoryKey(item)
        const key = `${item.currency}:${category}`
        const cat = byCategory.get(key) ?? {
          currency: item.currency,
          key: category,
          category: item.category,
          customCategory: item.customCategory,
          cents: 0,
        }
        cat.cents += item.shareCents
        byCategory.set(key, cat)
      }
    }

    const q = args.q.trim().toLowerCase().slice(0, 100)
    const tag = args.tag?.trim().toLowerCase() ?? ''
    const dir = args.order === 'asc' ? 1 : -1
    const matches = all
      .filter(
        (item) =>
          (args.source === 'all' || item.source === args.source) &&
          (args.category === 'all' || categoryKey(item) === args.category) &&
          (!tag || item.tags.includes(tag)) &&
          (!q ||
            item.description.toLowerCase().includes(q) ||
            item.tags.some((t) => t.includes(q.replace(/^#/, '')))),
      )
      .sort((a, b) =>
        args.sort === 'amount'
          ? (a.amountCents - b.amountCents) * dir ||
            (b._creationTime - a._creationTime)
          : a.date.localeCompare(b.date) * dir || (b._creationTime - a._creationTime) * dir,
      )

    return {
      month,
      items: matches.slice(0, limit).map(({ _creationTime: _, ...item }) => item),
      hasMore: matches.length > limit,
      matchCount: matches.length,
      totals: [...totals]
        .map(([currency, row]) => ({ currency, ...row }))
        .sort((a, b) => b.share - a.share),
      byCategory: [...byCategory.values()].sort((a, b) => b.cents - a.cents),
      tags: [...new Set(all.flatMap((item) => item.tags))].sort(),
      truncated,
      // The same as `budgets.monthSpending`, so the dashboard and the
      // phone's Home and Spending tabs read the month once.
      spending: spendingOf(all),
    }
  },
})
