import type { OptimisticLocalStore } from 'convex/browser'
import type { FunctionArgs, FunctionReturnType } from 'convex/server'

import { categoryKey, type Category, type PaymentMethod } from '@settlr/shared/schemas'
import { computeSplit, equalSplit, itemisedSplit } from '@settlr/shared/split'
import { api } from './convex/_generated/api'
import { friendDelta, myFriendShare } from './convex/lib/ledger'

// Showing a new expense before Convex has answered. Both apps pass these to
// `withOptimisticUpdate`: they put the expense in the lists on screen the
// moment you add it. Once the mutation is done (or refused), Convex drops
// what's written here for what the server says. Only the rows are guessed;
// totals and balances follow with the answer, a moment later.

const PENDING = 'pending:'
let made = 0

/** An expense that's still being saved: it can't be opened, edited or deleted yet. */
export function isPending(id: string) {
  return id.startsWith(PENDING)
}

type Listed = { date: string; amountCents: number }

/** A list that shows everything, the latest at the top. */
const NEWEST_FIRST = { sort: 'date', order: 'desc', limit: Infinity } as const

/**
 * `row` in a list sorted and cut like the server does it, or null when it
 * belongs further down than the list goes. `beforeEquals` is where the
 * newest goes among equals: lists read off an index have it first going
 * down and last going up.
 */
export function place<Row extends Listed, List extends { items: Array<Row>; hasMore: boolean }>(
  list: List,
  row: Row,
  { sort, order, limit }: { sort: 'date' | 'amount'; order: 'asc' | 'desc'; limit: number },
  beforeEquals = order === 'desc',
): List | null {
  const key = (r: Row) => (sort === 'amount' ? r.amountCents : r.date)
  const found = list.items.findIndex((r) =>
    key(r) === key(row) ? beforeEquals : order === 'desc' ? key(r) < key(row) : key(r) > key(row),
  )
  const at = found < 0 ? list.items.length : found
  if (at >= limit || (found < 0 && list.hasMore)) return null
  const items = [...list.items.slice(0, at), row, ...list.items.slice(at)]
  // Anything else the list has (e.g. `settledThrough`) stays as it was.
  return { ...list, items: items.slice(0, limit), hasMore: list.hasMore || items.length > limit }
}

type Saved = { category: Category; customCategoryId?: string | null }

/** The category as the server will save it: one of your own is filed under 'other'. */
function categoryOf(store: OptimisticLocalStore, args: Saved) {
  if (!args.customCategoryId) return { category: args.category, customCategory: null }
  const own = store.getQuery(api.categories.list, {}) ?? []
  return {
    category: 'other' as const,
    customCategory: own.find((c) => c.id === args.customCategoryId) ?? null,
  }
}

/** How the server will save it was paid: picking a card or a bank account says how. */
function methodOf(args: {
  paymentMethod?: PaymentMethod | null
  creditCardId?: string | null
  bankAccountId?: string | null
}) {
  return args.creditCardId ? 'card' : args.bankAccountId ? 'upi' : (args.paymentMethod ?? null)
}

type MonthItem = FunctionReturnType<typeof api.expenses.month>['items'][number]
type Pending<T> = Omit<T, 'id'> & { id: string }

/**
 * Puts it in "every expense this month" (All expenses, Home, Spending), and
 * on the bill of the credit card it was paid with.
 */
function addToMonthAndBill(
  store: OptimisticLocalStore,
  creditCardId: string | null | undefined,
  item: MonthItem,
) {
  for (const { args, value } of store.getAllQueries(api.expenses.month)) {
    if (!value || args.month !== item.date.slice(0, 7) || args.q || args.tag) continue
    if (args.source !== 'all' && args.source !== item.source) continue
    if (args.category !== 'all' && args.category !== categoryKey(item)) continue
    // Sorted by hand there: `expenses.month` has its own order for equals.
    const placed = place(value, item, args, args.sort === 'amount' || args.order === 'asc')
    if (placed) store.setQuery(api.expenses.month, args, { ...value, ...placed })
  }
  for (const { args, value } of store.getAllQueries(api.creditCards.statement)) {
    if (!value || args.cardId !== creditCardId) continue
    if (item.date < value.start || item.date > value.end) continue
    const placed = place({ items: value.items, hasMore: value.truncated }, item, NEWEST_FIRST)
    if (placed) store.setQuery(api.creditCards.statement, args, { ...value, items: placed.items })
  }
}

export function addPersonalExpense(
  store: OptimisticLocalStore,
  args: FunctionArgs<typeof api.personal.add>,
) {
  type Row = FunctionReturnType<typeof api.personal.month>['items'][number]
  const members = store.getQuery(api.family.list, {})
  const row: Pending<Row> = {
    id: `${PENDING}${++made}`,
    description: args.description.trim(),
    amountCents: args.amountCents,
    currency: args.currency,
    ...categoryOf(store, args),
    date: args.date,
    // The file is there only once it's saved.
    receiptId: null,
    tags: args.tags ?? [],
    recurring: false,
    familyMember: members?.find((m) => m.id === args.familyMemberId) ?? null,
    paymentMethod: methodOf(args),
    creditCardId: args.creditCardId ?? null,
    bankAccountId: args.bankAccountId ?? null,
  }
  const month = args.date.slice(0, 7)

  for (const { args: on, value } of store.getAllQueries(api.personal.month)) {
    if (!value || on.month !== month) continue
    const placed = place({ items: value.items, hasMore: value.truncated }, row as Row, NEWEST_FIRST)
    if (placed) store.setQuery(api.personal.month, on, { ...value, items: placed.items })
  }
  for (const { args: on, value } of store.getAllQueries(api.family.member)) {
    if (!value || on.month !== month || on.memberId !== args.familyMemberId) continue
    const placed = place({ items: value.items, hasMore: value.truncated }, row as Row, NEWEST_FIRST)
    if (placed) store.setQuery(api.family.member, on, { ...value, items: placed.items })
  }
  addToMonthAndBill(store, args.creditCardId, {
    key: `personal:${row.id}`,
    source: 'personal',
    id: row.id,
    description: row.description,
    category: row.category,
    customCategory: row.customCategory,
    date: row.date,
    currency: row.currency,
    amountCents: row.amountCents,
    shareCents: row.amountCents,
    paidBy: 'You',
    where: null,
    forMember: row.familyMember && { id: row.familyMember.id, name: row.familyMember.name },
    hasReceipt: false,
    tags: row.tags,
    paymentMethod: row.paymentMethod,
  })
}

export function addFriendExpense(
  store: OptimisticLocalStore,
  args: FunctionArgs<typeof api.friends.addExpense>,
) {
  type Entry = FunctionReturnType<typeof api.friends.entries>['items'][number]
  const id = `${PENDING}${++made}`
  const { category, customCategory } = categoryOf(store, args)
  const expense = {
    kind: 'expense' as const,
    description: args.description.trim(),
    amountCents: args.amountCents,
    currency: args.currency,
    category,
    paidBy: args.paidBy,
    split: args.split,
    owedCents: args.split === 'exact' ? args.owedCents : undefined,
    date: args.date,
    tags: args.tags?.length ? args.tags : undefined,
    paymentMethod: methodOf(args),
  }
  const row = {
    ...expense,
    _id: id,
    _creationTime: Date.now(),
    id,
    customCategory: customCategory ?? undefined,
    creditCardId: args.creditCardId ?? undefined,
    bankAccountId: args.bankAccountId ?? undefined,
    effectCents: friendDelta(expense as Parameters<typeof friendDelta>[0]),
    canConfirm: false,
    settled: false,
  } as unknown as Entry

  for (const { args: on, value } of store.getAllQueries(api.friends.entries)) {
    if (!value || on.friendId !== args.friendId || on.q) continue
    if (on.category !== 'all' && on.category !== categoryKey({ category, customCategory })) continue
    if (on.paidBy && on.paidBy !== args.paidBy) continue
    const placed = place(value, row, on)
    if (placed) store.setQuery(api.friends.entries, on, placed)
  }

  const friend =
    store.getQuery(api.friends.get, { friendId: args.friendId }) ??
    store.getQuery(api.friends.list, {})?.find((f) => f.id === args.friendId)
  if (!friend) return
  addToMonthAndBill(store, args.creditCardId, {
    key: `friend:${id}`,
    source: 'friend',
    id,
    description: expense.description,
    category,
    customCategory,
    date: args.date,
    currency: args.currency,
    amountCents: args.amountCents,
    shareCents: myFriendShare(expense),
    paidBy: args.paidBy === 'me' ? 'You' : friend.name,
    where: { id: friend.id, name: friend.name },
    forMember: null,
    hasReceipt: false,
    tags: args.tags ?? [],
    paymentMethod: expense.paymentMethod,
  })
}

export function addGroupExpense(
  store: OptimisticLocalStore,
  args: FunctionArgs<typeof api.groups.addExpense>,
) {
  type Row = FunctionReturnType<typeof api.groups.expenses>['items'][number]
  const group = store.getQuery(api.groups.get, { groupId: args.groupId })
  // Who owes what depends on the group's members.
  if (!group) return
  const order = group.members.map((m) => m.id)
  const { split } = args
  const owed = !split
    ? equalSplit(args.amountCents, args.splitAmong, order)
    : split.mode === 'items'
      ? itemisedSplit(split.items ?? [], split.extraCents ?? 0, order)
      : computeSplit(split.mode, args.amountCents, split.inputs ?? {}, order)
  const shares = Object.fromEntries([...owed].filter(([, cents]) => cents > 0))
  const { category, customCategory } = categoryOf(store, args)
  const row: Pending<Row> = {
    id: `${PENDING}${++made}`,
    description: args.description.trim(),
    amountCents: args.amountCents,
    paidBy: args.paidBy,
    splitAmong: split ? order.filter((id) => owed.has(id)) : args.splitAmong,
    splitMode: split?.mode ?? 'equal',
    split: split ? { ...split, owed: Object.fromEntries(owed) } : null,
    owed: shares,
    original: args.original ?? null,
    tags: args.tags ?? [],
    recurring: false,
    category,
    customCategory,
    date: args.date,
    receiptId: null,
    paymentMethod: methodOf(args),
    creditCardId: args.creditCardId ?? null,
    bankAccountId: args.bankAccountId ?? null,
    // Something new is never settled history.
    settled: false,
  }

  for (const { args: on, value } of store.getAllQueries(api.groups.expenses)) {
    if (!value || on.groupId !== args.groupId || on.q) continue
    if (on.category !== 'all' && on.category !== categoryKey(row)) continue
    if (on.paidBy && on.paidBy !== args.paidBy) continue
    const placed = place(value, row as Row, on)
    if (placed) store.setQuery(api.groups.expenses, on, placed)
  }

  addToMonthAndBill(store, args.creditCardId, {
    key: `group:${row.id}`,
    source: 'group',
    id: row.id,
    description: row.description,
    category,
    customCategory,
    date: args.date,
    currency: group.currency,
    amountCents: args.amountCents,
    shareCents: shares[group.meMemberId] ?? 0,
    paidBy:
      args.paidBy === group.meMemberId
        ? 'You'
        : (group.members.find((m) => m.id === args.paidBy)?.name ?? 'Someone'),
    where: { id: group.id, name: group.name },
    forMember: null,
    hasReceipt: false,
    tags: row.tags,
    paymentMethod: row.paymentMethod,
  })
}
