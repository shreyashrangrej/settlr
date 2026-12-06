import { plural } from '@settlr/shared/format'
import { hasStayDates, nightsStayed, presentOn, tripDay, type Stay } from '@settlr/shared/trip'

import { defaultGroupSplit, type GroupSplit } from '@/lib/expense-form'

// Trips on the phone: the group screen's trip card, and where a new
// expense's split starts when people came and went on different days.
// Kept free of React so it's tested on its own (trip.test.ts).

type Trip = { startDate: string | null; endDate: string | null }

/** Whether the group is a trip (it has a first and a last day). */
export function isTrip(group: Trip): group is { startDate: string; endDate: string } {
  return Boolean(group.startDate && group.endDate)
}

/** The trip card's heading: "Day 2 of 4", "Starts in 3 days", "Trip over". */
export function tripHeadline(trip: { startDate: string; endDate: string }, today: string) {
  const day = tripDay(trip, today)
  if (day.phase === 'during') return `Day ${day.day} of ${day.total}`
  if (day.phase === 'before') return day.daysToGo === 1 ? 'Starts tomorrow' : `Starts in ${plural(day.daysToGo, 'day')}`
  return 'Trip over'
}

/**
 * A new group expense's split: everyone equally, paid by you; on a trip
 * where people came and went, only whoever was there on `date`.
 */
export function startingSplit(members: Array<Stay & { id: string }>, meId: string, date: string): GroupSplit {
  const split = defaultGroupSplit(
    members.map((m) => m.id),
    meId,
  )
  return hasStayDates(members) ? { ...split, included: presentOn(members, date) } : split
}

/** Shares by nights stayed, for a place to stay; null when nobody's nights can be told. */
export function nightsShares(members: Array<Stay & { id: string }>, trip: Trip) {
  if (!hasStayDates(members) && !isTrip(trip)) return null
  const shares: Record<string, number> = {}
  for (const m of members) {
    const nights = nightsStayed(m, trip)
    if (nights) shares[m.id] = nights
  }
  return Object.keys(shares).length > 0 ? shares : null
}

/** The habits target for where an expense goes ('personal', 'friend:<id>', 'group:<id>'). */
export function habitTarget(target: { kind: 'personal' } | { kind: 'friend' | 'group'; id: string }) {
  return target.kind === 'personal' ? 'personal' : `${target.kind}:${target.id}`
}
