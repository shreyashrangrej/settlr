import { equalSplit, otherOwes, type FriendSplit } from '@settlr/shared/split'

import type { Doc } from '../_generated/dataModel'

// Balance math. Everything is integer cents. The rules the forms preview
// too (friend splits, equal shares) live in @settlr/shared/split.

type FriendEntry = Pick<
  Doc<'friendEntries'>,
  'kind' | 'amountCents' | 'paidBy'
> & { split?: FriendSplit; owedCents?: number }

/**
 * How much an entry changes what the friend owes you (positive: they owe
 * you more).
 */
export function friendDelta(entry: FriendEntry) {
  const owedByOther =
    entry.kind === 'expense' && entry.split
      ? otherOwes({ amountCents: entry.amountCents, split: entry.split, owedCents: entry.owedCents })
      : entry.amountCents
  return entry.paidBy === 'me' ? owedByOther : -owedByOther
}

/** Your own share of a one-on-one expense (what it cost you). */
export function myFriendShare(entry: {
  amountCents: number
  paidBy: 'me' | 'friend'
  split: FriendSplit
  owedCents?: number
}) {
  const owed = otherOwes(entry)
  return entry.paidBy === 'me' ? entry.amountCents - owed : owed
}

export function addToBalance(
  balances: Record<string, number>,
  currency: string,
  cents: number,
) {
  const next = { ...balances, [currency]: (balances[currency] ?? 0) + cents }
  if (next[currency] === 0) delete next[currency]
  return next
}

export type FriendExpenseSummary = Record<
  string,
  { count: number; totalCents: number; shareCents: number }
>

/**
 * Updates a friend's running per-currency expense summary after adding (`1`)
 * or removing (`-1`) an expense entry. Callers patch the result onto the
 * friend doc in the same mutation as the entry write.
 */
export function applyFriendExpenseSummary(
  summary: FriendExpenseSummary,
  entry: {
    currency: string
    amountCents: number
    paidBy: 'me' | 'friend'
    split: FriendSplit
    owedCents?: number
  },
  sign: 1 | -1,
): FriendExpenseSummary {
  const prev = summary[entry.currency] ?? { count: 0, totalCents: 0, shareCents: 0 }
  const count = prev.count + sign
  const next = { ...summary }
  if (count <= 0) {
    delete next[entry.currency]
  } else {
    next[entry.currency] = {
      count,
      totalCents: prev.totalCents + sign * entry.amountCents,
      shareCents: prev.shareCents + sign * myFriendShare(entry),
    }
  }
  return next
}

type Group = Doc<'groups'>
type GroupExpense = Pick<
  Doc<'groupExpenses'>,
  'amountCents' | 'paidBy' | 'splitAmong' | 'category' | 'date' | 'split'
>

/**
 * What each member owes for an expense, in integer cents: the stored split
 * when it was split unequally, otherwise equal shares where leftover cents
 * go to the first participants (in group member order), so shares always
 * sum to the total.
 */
export function shares(
  expense: Pick<GroupExpense, 'amountCents' | 'splitAmong' | 'split'>,
  memberOrder: Array<string>,
) {
  if (expense.split) {
    return new Map(Object.entries(expense.split.owed).filter(([, cents]) => cents > 0))
  }
  return equalSplit(expense.amountCents, expense.splitAmong, memberOrder)
}

/**
 * The group's running totals after adding (`sign` 1) or removing (`sign`
 * -1) an expense. Callers patch the result onto the group in the same
 * mutation that inserts or deletes the expense.
 */
export function applyGroupExpense(
  group: Group,
  expense: GroupExpense,
  sign: 1 | -1,
) {
  const order = group.members.map((m) => m.id)
  const owed = shares(expense, order)
  const month = expense.date.slice(0, 7)
  return {
    members: group.members.map((m) => ({
      ...m,
      paidCents:
        m.paidCents + (m.id === expense.paidBy ? sign * expense.amountCents : 0),
      owedCents: m.owedCents + sign * (owed.get(m.id) ?? 0),
    })),
    expenseCount: group.expenseCount + sign,
    totalCents: group.totalCents + sign * expense.amountCents,
    byCategory: addToBalance(
      group.byCategory,
      expense.category,
      sign * expense.amountCents,
    ),
    byMonth: addToBalance(group.byMonth, month, sign * expense.amountCents),
  }
}

type MemberTotals = { paidCents: number; owedCents: number; settledCents?: number }

/**
 * Where a member stands in their group: what they paid minus their share of
 * the expenses, plus the settle-up payments they made less those they got.
 * Positive: the others owe them.
 */
export function memberNet(member: MemberTotals) {
  return member.paidCents - member.owedCents + (member.settledCents ?? 0)
}

/**
 * The group's members after recording (`sign` 1) or deleting (`sign` -1) a
 * settle-up payment: the payer's balance goes up, the recipient's down.
 */
export function applyGroupPayment(
  group: Group,
  payment: Pick<Doc<'groupPayments'>, 'from' | 'to' | 'amountCents'>,
  sign: 1 | -1,
) {
  const change = (memberId: string) =>
    memberId === payment.from
      ? sign * payment.amountCents
      : memberId === payment.to
        ? -sign * payment.amountCents
        : 0
  return {
    members: group.members.map((m) => {
      const delta = change(m.id)
      return delta === 0 ? m : { ...m, settledCents: (m.settledCents ?? 0) + delta }
    }),
  }
}

export type Settlement = { from: string; to: string; amountCents: number }

/**
 * Greedy settle-up: repeatedly match the biggest debtor with the biggest
 * creditor. Produces at most n - 1 transfers.
 */
export function settleUp(members: Array<MemberTotals & { id: string }>) {
  const net = members.map((m) => ({ id: m.id, cents: memberNet(m) }))
  const creditors = net.filter((b) => b.cents > 0)
  const debtors = net
    .filter((b) => b.cents < 0)
    .map((b) => ({ id: b.id, cents: -b.cents }))
  const settlements: Array<Settlement> = []

  while (creditors.length && debtors.length) {
    creditors.sort((a, b) => b.cents - a.cents)
    debtors.sort((a, b) => b.cents - a.cents)
    const creditor = creditors[0]
    const debtor = debtors[0]
    const amount = Math.min(creditor.cents, debtor.cents)
    settlements.push({ from: debtor.id, to: creditor.id, amountCents: amount })
    creditor.cents -= amount
    debtor.cents -= amount
    if (creditor.cents === 0) creditors.shift()
    if (debtor.cents === 0) debtors.shift()
  }
  return settlements
}
