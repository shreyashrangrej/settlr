// Trip dates: a group's first and last day, and the days each member was
// there. Dates are `YYYY-MM-DD` strings (UTC), both ends included, so they
// compare as text.

export type Stay = { from?: string | null; to?: string | null }

const DAY_MS = 24 * 60 * 60 * 1000

/** Whole days from `from` to `to` (0 for the same day). */
export function daysBetween(from: string, to: string) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS)
}

/** `date` moved by `days`. */
export function addDays(date: string, days: number) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10)
}

/** Whether someone with these stay dates was there on `date`. Open ends always count. */
export function wasThere(stay: Stay, date: string) {
  return (!stay.from || date >= stay.from) && (!stay.to || date <= stay.to)
}

/**
 * The members who were there on `date`, in group order. Everyone, if no
 * one would be (so an expense always has someone to split with).
 */
export function presentOn<T extends Stay & { id: string }>(members: Array<T>, date: string) {
  const here = members.filter((m) => wasThere(m, date)).map((m) => m.id)
  return here.length > 0 ? here : members.map((m) => m.id)
}

/** Whether anyone in the group has stay dates. */
export function hasStayDates(members: Array<Stay>) {
  return members.some((m) => Boolean(m.from || m.to))
}

/**
 * Nights each member stayed, for splitting a place to stay: from their
 * arrival (or the trip's start) to their leaving day (or the trip's end).
 * Null for a member whose nights can't be told (no dates to go on).
 */
export function nightsStayed(
  member: Stay,
  trip: { startDate?: string | null; endDate?: string | null },
) {
  const from = member.from || trip.startDate
  const to = member.to || trip.endDate
  if (!from || !to || to < from) return null
  return daysBetween(from, to)
}

/** Day `n` of `total` of a trip on `today`, or where today is relative to it. */
export function tripDay(trip: { startDate: string; endDate: string }, today: string) {
  const total = daysBetween(trip.startDate, trip.endDate) + 1
  if (today < trip.startDate) {
    return { phase: 'before' as const, total, daysToGo: daysBetween(today, trip.startDate) }
  }
  if (today > trip.endDate) return { phase: 'after' as const, total }
  return { phase: 'during' as const, total, day: daysBetween(trip.startDate, today) + 1 }
}

/** Every date of a trip, in order (at most a year of them). */
export function tripDates(startDate: string, endDate: string) {
  const days = Math.min(daysBetween(startDate, endDate), 366)
  return Array.from({ length: days + 1 }, (_, i) => addDays(startDate, i))
}
