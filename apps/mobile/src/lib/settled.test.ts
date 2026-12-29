import { expect, test } from 'vitest'

import { settledSections } from './settled'

// As the server lists them: open first, then settled history.
const rows = [
  { date: '2026-03-06', settled: false },
  { date: '2026-03-03', settled: false },
  { date: '2026-03-05', settled: true },
  { date: '2026-03-03', settled: true },
]
const byDay = (items: typeof rows) =>
  [...new Set(items.map((e) => e.date))].map((day) => ({ key: day, title: day, items: items.filter((e) => e.date === day) }))

test('settled rows get sections of their own, after the open ones', () => {
  // An expense added after settling up, dated before it: that day shows on both sides.
  expect(settledSections(rows, byDay).map((s) => [s.key, s.title, s.items.length])).toEqual([
    ['2026-03-06', '2026-03-06', 1],
    ['2026-03-03', '2026-03-03', 1],
    ['settled:2026-03-05', 'Settled · 2026-03-05', 1],
    ['settled:2026-03-03', 'Settled · 2026-03-03', 1],
  ])
})

test('nothing settled, no change; a section without a heading gets one', () => {
  const open = rows.map((e) => ({ ...e, settled: false }))
  expect(settledSections(open, byDay)).toEqual(byDay(open))
  const one = (items: typeof rows) => [{ key: 'amount', items }]
  expect(settledSections(rows, one)).toEqual([
    { key: 'amount', items: rows.slice(0, 2) },
    { key: 'settled:amount', title: 'Settled', items: rows.slice(2) },
  ])
})
