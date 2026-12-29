import type { Doc } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'
import { friendDelta, memberNet, shares } from './ledger'

// Settled history: everything recorded up to the last time a friend's
// ledger or a group was all square. It's paid off, so the lists fold it away
// (`settled: 'hide'`) and list what came after it first (`'show'`).
//
// It goes by when rows were recorded, not by their dates: an expense added
// after you settled up, even one dated before the payment, is still owed,
// and it doesn't undo the settling before it.
//
// It walks back from today's balances, newest first, undoing each row
// until nobody owes anything. The rows it undid are the open ones, which the
// list then shows without reading them again. That's cheap for a ledger
// that's settled now and then, since it stops at the last time it was. One
// that has never been square stops after `MAX_SCAN` rows and folds nothing.
//
// A payment still waiting for the recipient to confirm it is never the row
// things were settled at, so it stays open where they can answer it. (One
// recorded before a later square point isn't seen, and folds away with it.)

const MAX_SCAN = 2000

const square = (balances: Map<string, number>) => [...balances.values()].every((c) => c === 0)

/**
 * Where it was last square: everything recorded up to `at` (a
 * `_creationTime`) is settled; `date` is the last settled row's date.
 */
export type SettledCut = { date: string; at: number }

type Row = { date: string; _creationTime: number }

/** Settled history: where it's cut, and the rows recorded since, newest first. */
export type Settled<T> = { cut: SettledCut; open: Array<T> } | { cut: null; open: null }

const NONE = { cut: null, open: null } as const

/** Whether `row` was recorded on or before `cut`. */
export function isSettled(row: { _creationTime: number }, cut: SettledCut | null) {
  return cut !== null && row._creationTime <= cut.at
}

/**
 * Walks `rows` newest recorded first, undoing each with `undo`, to the
 * newest row at which `balances` were all zero, unless that row `holds`.
 */
async function lastSquare<T extends Row>(
  balances: Map<string, number>,
  rows: AsyncIterable<T>,
  undo: (row: T) => void,
  holds: (row: T) => boolean,
): Promise<Settled<T>> {
  const open: Array<T> = []
  for await (const row of rows) {
    if (square(balances) && !holds(row)) return { cut: { date: row.date, at: row._creationTime }, open }
    if (open.length >= MAX_SCAN) return NONE
    undo(row)
    open.push(row)
  }
  // Square only before anything was recorded: nothing is settled.
  return NONE
}

/** Where you and a friend were last square in every currency. */
export async function friendSettled(ctx: QueryCtx, friend: Doc<'friends'>) {
  const balances = new Map(Object.entries(friend.balances).map(([c, cents]) => [c, cents ?? 0]))
  const rows = ctx.db
    .query('friendEntries')
    .withIndex('by_friendId', (q) => q.eq('friendId', friend._id))
    .order('desc')
  return await lastSquare(
    balances,
    rows,
    (entry) => {
      balances.set(entry.currency, (balances.get(entry.currency) ?? 0) - friendDelta(entry))
    },
    (entry) => entry.kind === 'payment' && Boolean(entry.unconfirmed),
  )
}

type GroupRow =
  | { kind: 'expense'; doc: Doc<'groupExpenses'>; date: string; _creationTime: number }
  | { kind: 'payment'; doc: Doc<'groupPayments'>; date: string; _creationTime: number }

/** A group's expenses and payments together, newest recorded first. */
async function* groupRows(ctx: QueryCtx, group: Doc<'groups'>): AsyncGenerator<GroupRow> {
  const expenses = ctx.db
    .query('groupExpenses')
    .withIndex('by_groupId', (q) => q.eq('groupId', group._id))
    .order('desc')
    [Symbol.asyncIterator]()
  const payments = ctx.db
    .query('groupPayments')
    .withIndex('by_groupId', (q) => q.eq('groupId', group._id))
    .order('desc')
    [Symbol.asyncIterator]()
  let expense = await expenses.next()
  let payment = await payments.next()
  while (!expense.done || !payment.done) {
    if (!payment.done && (expense.done || payment.value._creationTime > expense.value._creationTime)) {
      const doc = payment.value
      yield { kind: 'payment', doc, date: doc.date, _creationTime: doc._creationTime }
      payment = await payments.next()
    } else if (!expense.done) {
      const doc = expense.value
      yield { kind: 'expense', doc, date: doc.date, _creationTime: doc._creationTime }
      expense = await expenses.next()
    }
  }
}

/** Where nobody in a group last owed anything. `open` is its expenses since. */
export async function groupSettled(
  ctx: QueryCtx,
  group: Doc<'groups'>,
): Promise<Settled<Doc<'groupExpenses'>>> {
  const order = group.members.map((m) => m.id)
  const net = new Map(group.members.map((m) => [m.id, memberNet(m)]))
  const add = (id: string, cents: number) => net.set(id, (net.get(id) ?? 0) + cents)
  const found = await lastSquare(
    net,
    groupRows(ctx, group),
    (row) => {
      if (row.kind === 'payment') {
        add(row.doc.from, -row.doc.amountCents)
        add(row.doc.to, row.doc.amountCents)
        return
      }
      add(row.doc.paidBy, -row.doc.amountCents)
      for (const [id, cents] of shares(row.doc, order)) add(id, cents)
    },
    (row) => row.kind === 'payment' && Boolean(row.doc.unconfirmed),
  )
  if (!found.cut) return NONE
  return {
    cut: found.cut,
    open: found.open.flatMap((row) => (row.kind === 'expense' ? [row.doc] : [])),
  }
}

/**
 * `rows` sorted as the list's indexes order them: by date or amount, then
 * by when they were recorded.
 */
export function sortLikeIndex<T extends Row & { amountCents: number }>(
  rows: Array<T>,
  sort: 'date' | 'amount',
  order: 'desc' | 'asc',
) {
  const dir = order === 'asc' ? 1 : -1
  return [...rows].sort((a, b) => {
    const first =
      sort === 'amount' ? a.amountCents - b.amountCents : a.date < b.date ? -1 : a.date > b.date ? 1 : 0
    return (first || a._creationTime - b._creationTime) * dir
  })
}
