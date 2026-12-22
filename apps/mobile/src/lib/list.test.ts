import { expect, test } from 'vitest'

import { listLines } from './list'

const id = (item: { id: string }) => item.id

test('headings and rows in one list, each section a card of its own', () => {
  const lines = listLines(
    [
      { key: '2026-12-22', title: 'Today', items: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] },
      { key: '2026-12-21', title: 'Yesterday', items: [{ id: 'd' }] },
    ],
    id,
  )
  expect(lines).toEqual([
    { kind: 'heading', key: 'heading:2026-12-22', title: 'Today' },
    { kind: 'row', key: 'a', item: { id: 'a' }, first: true, last: false },
    { kind: 'row', key: 'b', item: { id: 'b' }, first: false, last: false },
    { kind: 'row', key: 'c', item: { id: 'c' }, first: false, last: true },
    { kind: 'heading', key: 'heading:2026-12-21', title: 'Yesterday' },
    { kind: 'row', key: 'd', item: { id: 'd' }, first: true, last: true },
  ])
})

test('no heading without a title, or without rows', () => {
  expect(listLines([{ key: 'all', items: [{ id: 'a' }] }], id)).toHaveLength(1)
  expect(listLines([{ key: 'empty', title: 'Today', items: [] }], id)).toEqual([])
  expect(listLines([], id)).toEqual([])
})
