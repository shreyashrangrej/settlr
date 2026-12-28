// Finding and sorting expenses inside a group, with a friend or in a month
// (components/find-sheet.tsx).

export const SORTS = { newest: 'Newest', oldest: 'Oldest', highest: 'Highest', lowest: 'Lowest' } as const
export type Sort = keyof typeof SORTS

export type Find = {
  q: string
  /** 'all', a built-in category, or the id of one of your own. */
  category: string
  /** '' for anyone; else a member's id, or 'me' and 'friend' with a friend. */
  paidBy: string
  sort: Sort
}

export const NO_FIND: Find = { q: '', category: 'all', paidBy: '', sort: 'newest' }

/** What the list queries take. */
export function findArgs(find: Find) {
  return {
    q: find.q.trim(),
    category: find.category,
    paidBy: find.paidBy,
    sort: find.sort === 'newest' || find.sort === 'oldest' ? ('date' as const) : ('amount' as const),
    order: find.sort === 'newest' || find.sort === 'highest' ? ('desc' as const) : ('asc' as const),
  }
}

/** Whether anything is left out of the list (sorting leaves nothing out). */
export const isFiltered = (find: Find) => find.q.trim() !== '' || find.category !== 'all' || find.paidBy !== ''

/** Whether it's still in days, or months: sorted by amount, those headings mean nothing. */
export const byDate = (find: Find) => find.sort === 'newest' || find.sort === 'oldest'

export function findKey(find: Find) {
  return [find.q.trim(), find.category, find.paidBy, find.sort].join('|')
}

/** "Show 2 expenses", "Show 50+ expenses", "Nothing matches". */
export function showLabel(count: number | undefined, hasMore: boolean) {
  if (count === undefined) return 'Looking…'
  if (count === 0) return 'Nothing matches'
  return `Show ${count}${hasMore ? '+' : ''} ${count === 1 && !hasMore ? 'expense' : 'expenses'}`
}

/** Where an expense lives, for the lists that hold every kind. */
export const SOURCES = { all: 'Everywhere', group: 'Groups', friend: 'Friends', personal: 'Personal' } as const
export type Source = keyof typeof SOURCES

/** `find` on a list that's all here already, newest first as it came. */
export function matching<T extends { description: string; category: string; customCategory: { id: string } | null; tags: Array<string>; amountCents: number }>(items: Array<T>, find: Find) {
  const q = find.q.trim().toLowerCase()
  const found = items.filter(
    (e) =>
      (find.category === 'all' || (e.customCategory?.id ?? e.category) === find.category) &&
      (!q || e.description.toLowerCase().includes(q) || e.tags.some((t) => t.includes(q.replace(/^#/, '')))),
  )
  if (find.sort === 'newest') return found
  if (find.sort === 'oldest') return found.reverse()
  const dir = find.sort === 'highest' ? -1 : 1
  return found.sort((a, b) => (a.amountCents - b.amountCents) * dir)
}
