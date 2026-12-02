// The search screen's logic: recent searches (kept on the phone in prefs)
// and putting found expenses under month headings.

export const MAX_RECENT_SEARCHES = 6

/** `query` added to the front of `recent`, once (any case), newest first. */
export function addRecentSearch(recent: Array<string>, query: string) {
  const q = query.trim().slice(0, 100)
  if (!q) return recent
  return [q, ...recent.filter((r) => r.toLowerCase() !== q.toLowerCase())].slice(
    0,
    MAX_RECENT_SEARCHES,
  )
}

/** A stored list, keeping only strings (prefs read it back from storage). */
export function parseRecentSearches(value: unknown) {
  return Array.isArray(value)
    ? value.filter((r): r is string => typeof r === 'string').slice(0, MAX_RECENT_SEARCHES)
    : []
}

/** Items (already newest first) in runs by month: `[{ month: '2026-11', items }]`. */
export function byMonth<T extends { date: string }>(items: Array<T>) {
  const runs: Array<{ month: string; items: Array<T> }> = []
  for (const item of items) {
    const month = item.date.slice(0, 7)
    const last = runs.at(-1)
    if (last && last.month === month) last.items.push(item)
    else runs.push({ month, items: [item] })
  }
  return runs
}
