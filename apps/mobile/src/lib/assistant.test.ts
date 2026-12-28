import { expect, it } from 'vitest'

import { changes, chatSections, type ExpenseLook } from './assistant'

const dinner: ExpenseLook = {
  description: 'Dinner at Thalassa',
  amountCents: 5400_00,
  currency: 'INR',
  category: 'food',
  customCategory: null,
  date: '2026-11-24',
  detail: 'You paid, split 5 ways',
}

it('lists every field an edit changed, and only those', () => {
  const after = { ...dinner, amountCents: 6200_00, date: '2026-11-25', detail: 'You paid, split 4 ways', paymentMethod: 'upi' as const }
  const rows = changes(dinner, after, '2026-11-26')
  expect(rows.map((r) => r.label)).toEqual(['Amount', 'Date', 'Split', 'Paid with'])
  expect(rows[0]).toEqual({ label: 'Amount', before: '₹5,400', after: '₹6,200' })
  expect(rows[3]).toEqual({ label: 'Paid with', before: 'Not set', after: 'UPI' })
  expect(changes(dinner, { ...dinner, paymentMethod: null }, '2026-11-26')).toEqual([])
})

it('files chats by day, week and before', () => {
  const now = new Date(2026, 10, 26, 9)
  const at = (...d: [number, number, number, number]) => ({ updatedAt: new Date(...d).getTime() })
  const sections = chatSections([at(2026, 10, 26, 1), at(2026, 10, 25, 23), at(2026, 10, 20, 8), at(2026, 10, 19, 23)], now)
  expect(sections.map((s) => [s.title, s.chats.length])).toEqual([
    ['Today', 1],
    ['This week', 2],
    ['Earlier', 1],
  ])
})
