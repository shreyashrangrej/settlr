import type { ListSection } from './list'

// Settled history on a friend's or a group's list: everything up to the
// last time nobody owed anything (the server works it out and marks those
// rows `settled`, convex/lib/settled.ts) is folded away until "Show".

/**
 * The list's sections with the settled rows (the server lists them after
 * the open ones) in sections of their own, headed "Settled · …".
 * `sectionsOf` groups rows into sections (by day or month); sorted by
 * amount, use one section.
 */
export function settledSections<T extends { settled?: boolean }>(
  items: Array<T>,
  sectionsOf: (items: Array<T>) => Array<ListSection<T>>,
): Array<ListSection<T>> {
  if (!items.some((e) => e.settled)) return sectionsOf(items)
  const open = sectionsOf(items.filter((e) => !e.settled))
  const settled = sectionsOf(items.filter((e) => e.settled)).map((s) => ({
    ...s,
    key: `settled:${s.key}`,
    title: s.title === undefined ? 'Settled' : `Settled · ${s.title}`,
  }))
  return [...open, ...settled]
}
