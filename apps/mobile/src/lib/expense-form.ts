import type { Category, Currency } from '@settlr/shared/schemas'
import {
  computeSplit,
  equalSplit,
  friendEffect as effectOf,
  itemisedSplit,
  otherOwes,
  splitProblem,
  type SplitItem,
} from '@settlr/shared/split'

// The Add expense screen's split state and what it sends to Convex, kept
// free of React so the rules are tested on their own (expense-form.test.ts).

export type GroupMode = 'equal' | 'exact' | 'percent' | 'shares' | 'items'

export type GroupSplit = {
  payer: string
  mode: GroupMode
  /** Equally: who shares it. */
  included: Array<string>
  /** Amounts: cents; %: basis points (1% = 100); Shares: counts. */
  inputs: Record<string, number>
  /** By item: the bill's lines and who had each. */
  items?: Array<SplitItem>
  /** By item: tax, tip and service, or a discount when it's negative. */
  extraCents?: number
}

/** A group expense paid in another currency: what was paid, and the rate to the group's. */
export type PaidIn = { currency: Currency; amountCents: number; rate: number }

/** What it comes to in the group's currency. */
export function converted(paid: PaidIn) {
  return Math.round(paid.amountCents * paid.rate)
}

/** An itemised bill's total: its lines plus tax and tip. */
export function itemsTotal(items: Array<SplitItem>, extraCents: number) {
  return items.reduce((sum, item) => sum + item.amountCents, 0) + extraCents
}

/** What's still missing from an itemised bill, or null. */
export function itemsProblem(items: Array<SplitItem>, extraCents: number) {
  if (items.length === 0) return 'Add the bill’s lines with their prices.'
  if (items.some((item) => item.amountCents <= 0)) return 'Every line needs a price.'
  if (items.some((item) => item.memberIds.length === 0)) return 'Every line needs at least one person.'
  if (itemsTotal(items, extraCents) <= 0) return 'The discount is more than the bill.'
  return null
}

export type FriendSplit = {
  paidBy: 'me' | 'friend'
  split: 'equal' | 'full' | 'exact'
  /** With 'exact': what the person who didn't pay owes, in cents. */
  owedCents: number
}

/** Everyone in, split equally, paid by you. */
export function defaultGroupSplit(memberIds: Array<string>, me: string): GroupSplit {
  return { payer: me, mode: 'equal', included: [...memberIds], inputs: {} }
}

/** Starting inputs when switching to a mode: an even split of `amountCents`. */
export function seedInputs(mode: GroupMode, memberIds: Array<string>, amountCents: number): Record<string, number> {
  if (mode === 'shares') return Object.fromEntries(memberIds.map((id) => [id, 1]))
  if (mode === 'percent') {
    const even = equalSplit(10_000, memberIds, memberIds)
    return Object.fromEntries(memberIds.map((id) => [id, even.get(id) ?? 0]))
  }
  if (mode === 'exact') {
    const even = equalSplit(amountCents, memberIds, memberIds)
    return Object.fromEntries(memberIds.map((id) => [id, even.get(id) ?? 0]))
  }
  return {}
}

/** Who owes what for the split as it stands (member order kept). */
export function groupOwed(split: GroupSplit, amountCents: number, order: Array<string>) {
  if (split.mode === 'equal') return equalSplit(amountCents, split.included, order)
  if (split.mode === 'items') return itemisedSplit(split.items ?? [], split.extraCents ?? 0, order)
  return computeSplit(split.mode, amountCents, split.inputs, order)
}

/** What's wrong with the split, or null. */
export function groupSplitProblem(split: GroupSplit, amountCents: number, order: Array<string>) {
  if (amountCents <= 0) return null
  const owed = groupOwed(split, amountCents, order)
  return splitProblem(split.mode, amountCents, split.mode === 'equal' || split.mode === 'items' ? {} : split.inputs, owed)
}

/** What an expense does to one member's balance: paid minus their share. */
export function effectFor(memberId: string, payer: string, amountCents: number, owed: Map<string, number>) {
  return (memberId === payer ? amountCents : 0) - (owed.get(memberId) ?? 0)
}

/** "Equally · 5", "Amounts", "Shares · 3": the split chip's label. */
export function groupSplitLabel(split: GroupSplit, amountCents: number, order: Array<string>) {
  if (split.mode === 'equal') return `Equally · ${split.included.length}`
  const people = groupOwed(split, amountCents, order).size
  const name = { exact: 'Amounts', percent: 'By %', shares: 'Shares', items: 'By item' }[split.mode]
  return people ? `${name} · ${people}` : name
}

/** What the other person owes for a friend expense, from the payer's side. */
export function friendOwed(split: FriendSplit, amountCents: number) {
  return otherOwes({ ...split, amountCents })
}

/** The friend expense's effect on your balance with them (positive: they owe you). */
export function friendEffect(split: FriendSplit, amountCents: number) {
  return effectOf({ ...split, amountCents })
}

export function friendSplitProblem(split: FriendSplit, amountCents: number) {
  if (split.split === 'exact' && (split.owedCents <= 0 || split.owedCents > amountCents)) {
    return amountCents > 0 ? 'Enter an amount up to the total.' : null
  }
  return null
}

type Common = {
  description: string
  amountCents: number
  category: Category
  date: string
}

/** Arguments for `groups.addExpense` (and, with an id, `updateExpense`). */
export function groupArgs(common: Common, split: GroupSplit, order: Array<string>) {
  const base = {
    ...common,
    paidBy: split.payer,
  }
  if (split.mode === 'equal') {
    return { ...base, splitAmong: order.filter((id) => split.included.includes(id)) }
  }
  const owed = groupOwed(split, common.amountCents, order)
  if (split.mode === 'items') {
    const items = (split.items ?? []).map((item) => ({ ...item, name: item.name.trim() || 'Item' }))
    return {
      ...base,
      splitAmong: [...owed.keys()],
      split: { mode: split.mode, items, ...(split.extraCents ? { extraCents: split.extraCents } : {}) },
    }
  }
  const inputs = Object.fromEntries(Object.entries(split.inputs).filter(([, v]) => v > 0))
  return {
    ...base,
    splitAmong: [...owed.keys()],
    split: { mode: split.mode, inputs },
  }
}

/** Arguments for `friends.addExpense` (and `updateExpense`). */
export function friendArgs(common: Common & { currency: Currency }, split: FriendSplit) {
  return {
    ...common,
    paidBy: split.paidBy,
    split: split.split,
    ...(split.split === 'exact' ? { owedCents: split.owedCents } : {}),
  }
}

/** Reads a group expense's saved split back into the form's state. */
export function splitFromSaved(
  saved: {
    paidBy: string
    splitAmong: Array<string>
    split: {
      mode: 'exact' | 'percent' | 'shares' | 'items'
      inputs?: Record<string, number>
      owed: Record<string, number>
      items?: Array<SplitItem>
      extraCents?: number
    } | null
  },
  memberIds: Array<string>,
): GroupSplit {
  if (!saved.split) {
    return { payer: saved.paidBy, mode: 'equal', included: saved.splitAmong, inputs: {} }
  }
  if (saved.split.mode === 'items') {
    if (saved.split.items?.length) {
      const { items, extraCents } = saved.split
      return { payer: saved.paidBy, mode: 'items', included: memberIds, inputs: {}, items, extraCents }
    }
    return { payer: saved.paidBy, mode: 'exact', included: memberIds, inputs: { ...saved.split.owed } }
  }
  return {
    payer: saved.paidBy,
    mode: saved.split.mode,
    included: memberIds,
    inputs: { ...(saved.split.inputs ?? saved.split.owed) },
  }
}
