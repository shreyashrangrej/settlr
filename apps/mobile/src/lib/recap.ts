/** How much a month's spending changed from the one before, in whole percent; null with nothing to compare. */
export function monthChange(now: number, before: number) {
  return before > 0 ? Math.round(((now - before) / before) * 100) : null
}

/** When a trashed expense can still be brought back, and until when it's there at all. */
export function trashState(row: { deletedAt: number; expiresAt: number; restorableUntil: number }, now: number) {
  if (now < row.restorableUntil) return 'restorable' as const
  return now < row.expiresAt ? ('pro' as const) : ('gone' as const)
}
