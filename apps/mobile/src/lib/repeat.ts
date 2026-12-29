import type { Frequency } from '@settlr/shared/schemas'

import type { FriendSplit, GroupMode, GroupSplit } from './expense-form'

// Repeating an expense (rent, subscriptions). Settlr adds it on each date;
// convex/recurring.ts has the same rules.

export type Repeat = 'never' | Frequency

export const REPEAT_LABELS: Record<Repeat, string> = {
  never: 'Doesn’t repeat',
  weekly: 'Every week',
  monthly: 'Every month',
  yearly: 'Every year',
}

/** The date after `iso`: the same day of the month, or the last one a short month has. */
export function nextDate(iso: string, frequency: Frequency) {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number]
  if (frequency === 'weekly') return new Date(Date.UTC(y, m - 1, d + 7)).toISOString().slice(0, 10)
  const months = y * 12 + (m - 1) + (frequency === 'monthly' ? 1 : 12)
  const year = Math.floor(months / 12)
  const month = (months % 12) + 1
  const day = Math.min(d, new Date(Date.UTC(year, month, 0)).getUTCDate())
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/** Why this expense can't repeat as it's split, or null. */
export function repeatProblem(where: { kind: 'personal' } | { kind: 'friend'; split: FriendSplit['split'] } | { kind: 'group'; mode: GroupMode; foreign: boolean }) {
  if (where.kind === 'friend' && where.split === 'exact') return 'Repeating expenses are split equally or owed in full.'
  if (where.kind === 'group' && (where.mode !== 'equal' || where.foreign)) {
    return 'Repeating expenses are split equally, in the group’s currency.'
  }
  return null
}

/**
 * A group repeat's saved split, for editing it. Whoever has left the group
 * since is out of it, and if that's who paid, it's you.
 */
export function repeatSplit(saved: { paidBy: string | null; splitAmong: Array<string> | null }, memberIds: Array<string>, meId: string): GroupSplit {
  return {
    payer: saved.paidBy && memberIds.includes(saved.paidBy) ? saved.paidBy : meId,
    mode: 'equal',
    included: memberIds.filter((id) => saved.splitAmong?.includes(id)),
    inputs: {},
  }
}

type Due = { description: string; amountCents: number; currency: string; nextDate: string; frequency: Frequency; paused: boolean }

/** What falls due in the 30 days from `today`: how many, what they come to, and the first. */
export function dueSoon(rows: Array<Due>, today: string) {
  const end = new Date(Date.parse(`${today}T00:00:00Z`) + 30 * 86_400_000).toISOString().slice(0, 10)
  const totals = new Map<string, number>()
  let count = 0
  let first: Due | null = null
  for (const row of rows) {
    if (row.paused) continue
    // A weekly one falls due more than once.
    for (let date = row.nextDate; date <= end; date = nextDate(date, row.frequency)) {
      count++
      totals.set(row.currency, (totals.get(row.currency) ?? 0) + row.amountCents)
      if (!first || row.nextDate < first.nextDate) first = row
    }
  }
  return { count, first, totals: [...totals].sort((a, b) => b[1] - a[1]) }
}
