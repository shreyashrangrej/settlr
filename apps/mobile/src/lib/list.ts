import { useState } from 'react'

/** A part of a list: its rows share a card, under a heading if it has one. */
export type ListSection<T> = { key: string; title?: string; items: Array<T> }

export type ListLine<T> =
  | { kind: 'heading'; key: string; title: string }
  | { kind: 'row'; key: string; item: T; first: boolean; last: boolean }

/** Sections as one flat list of lines, so only those on screen need drawing (ListScreen). */
export function listLines<T>(sections: Array<ListSection<T>>, keyOf: (item: T) => string): Array<ListLine<T>> {
  return sections.flatMap(({ key, title, items }): Array<ListLine<T>> => {
    const rows = items.map((item, i): ListLine<T> => ({
      kind: 'row',
      key: keyOf(item),
      item,
      first: i === 0,
      last: i === items.length - 1,
    }))
    return title === undefined || rows.length === 0 ? rows : [{ kind: 'heading', key: `heading:${key}`, title }, ...rows]
  })
}

/**
 * The last answer while the next one loads ("Show more"), so the list
 * doesn't blink back to its start. Only for the same `subject`: another
 * month's list isn't this one's.
 */
export function useKept<T>(value: T | undefined, subject: string): T | undefined {
  const [kept, setKept] = useState({ value, subject })
  if (value !== undefined && (kept.value !== value || kept.subject !== subject)) setKept({ value, subject })
  if (value !== undefined) return value
  return kept.subject === subject ? kept.value : undefined
}
