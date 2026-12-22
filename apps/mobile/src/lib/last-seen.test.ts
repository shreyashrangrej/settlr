import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { openLastSeen, type SavedFile } from './last-seen'

let text: string | null = null
const file: SavedFile & { writes: number } = {
  writes: 0,
  read: () => text,
  write: (t) => {
    text = t
    file.writes++
  },
  clear: () => {
    text = null
  },
}

beforeEach(() => {
  vi.useFakeTimers()
  text = null
  file.writes = 0
})
afterEach(() => vi.useRealTimers())

const friends = [{ id: 'f1', name: 'Priya', balances: { INR: 45000 } }]

test('the next start has what was seen last', () => {
  const first = openLastSeen(file, 'alice', '1.5.0')
  expect(first.get('friends:list', '{}')).toBeUndefined()
  first.set('friends:list', '{}', friends)
  first.set('groups:list', '{}', [])
  first.set('friends:list', '{}', [...friends, ...friends])
  vi.runAllTimers()
  // A burst is one write.
  expect(file.writes).toBe(1)

  const next = openLastSeen(file, 'alice', '1.5.0')
  expect(next.get('friends:list', '{}')).toEqual([...friends, ...friends])
  expect(next.get('groups:list', '{}')).toEqual([])
})

test('another month’s list isn’t shown as this month’s', () => {
  const first = openLastSeen(file, 'alice', '1.5.0')
  first.set('expenses:month', '{"month":"2026-11"}', { items: [1] })
  vi.runAllTimers()
  const next = openLastSeen(file, 'alice', '1.5.0')
  expect(next.get('expenses:month', '{"month":"2026-12"}')).toBeUndefined()
  // Only the latest arguments are kept, so the file doesn't grow.
  next.set('expenses:month', '{"month":"2026-12"}', { items: [2] })
  expect(next.get('expenses:month', '{"month":"2026-11"}')).toBeUndefined()
})

test('nobody sees another account’s, and a new version starts afresh', () => {
  const first = openLastSeen(file, 'alice', '1.5.0')
  first.set('friends:list', '{}', friends)
  vi.runAllTimers()
  expect(openLastSeen(file, 'bob', '1.5.0').get('friends:list', '{}')).toBeUndefined()
  expect(openLastSeen(file, 'alice', '1.6.0').get('friends:list', '{}')).toBeUndefined()
})

test('nothing is written after signing out', () => {
  const seen = openLastSeen(file, 'alice', '1.5.0')
  seen.set('friends:list', '{}', friends)
  seen.close()
  file.clear()
  vi.runAllTimers()
  expect(text).toBeNull()
})

test('a damaged file counts as none', () => {
  const answers = ['', ',"answers":null', ',"answers":123', ',"answers":"x"', ',"answers":[]']
  for (const bad of ['', '{', 'null', '[]', ...answers.map((a) => `{"user":"alice","version":"1.5.0"${a}}`)]) {
    text = bad
    const seen = openLastSeen(file, 'alice', '1.5.0')
    expect(seen.get('friends:list', '{}')).toBeUndefined()
    // And it's put right by the next answers.
    seen.set('friends:list', '{}', friends)
    vi.runAllTimers()
    expect(openLastSeen(file, 'alice', '1.5.0').get('friends:list', '{}')).toEqual(friends)
  }
})
