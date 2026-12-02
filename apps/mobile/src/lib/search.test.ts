import { describe, expect, test } from 'vitest'

import { addRecentSearch, byMonth, MAX_RECENT_SEARCHES, parseRecentSearches } from './search'

describe('recent searches', () => {
  test('newest first, trimmed, and never twice in any case', () => {
    let recent: Array<string> = []
    recent = addRecentSearch(recent, '  taxi ')
    recent = addRecentSearch(recent, 'Rohan')
    recent = addRecentSearch(recent, 'TAXI')
    expect(recent).toEqual(['TAXI', 'Rohan'])
  })

  test('blank searches aren’t kept, and the list stays short', () => {
    expect(addRecentSearch(['taxi'], '   ')).toEqual(['taxi'])
    let recent: Array<string> = []
    for (let i = 0; i < 10; i++) recent = addRecentSearch(recent, `q${i}`)
    expect(recent).toHaveLength(MAX_RECENT_SEARCHES)
    expect(recent[0]).toBe('q9')
  })

  test('read back from storage, anything but strings is dropped', () => {
    expect(parseRecentSearches(['taxi', 4, 'rohan'])).toEqual(['taxi', 'rohan'])
    expect(parseRecentSearches('taxi')).toEqual([])
    expect(parseRecentSearches(undefined)).toEqual([])
  })
})

describe('byMonth', () => {
  test('keeps the order and starts a run at each new month', () => {
    const items = [
      { date: '2026-11-26', id: 'a' },
      { date: '2026-11-19', id: 'b' },
      { date: '2026-10-28', id: 'c' },
      { date: '2025-11-02', id: 'd' },
    ]
    expect(byMonth(items).map((run) => [run.month, run.items.map((i) => i.id)])).toEqual([
      ['2026-11', ['a', 'b']],
      ['2026-10', ['c']],
      ['2025-11', ['d']],
    ])
    expect(byMonth([])).toEqual([])
  })
})
