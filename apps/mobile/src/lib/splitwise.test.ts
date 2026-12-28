import { groupNameOf, parseSplitwise } from '@settlr/shared/splitwise'
import { expect, it } from 'vitest'

const EXPORT = `Date,Description,Category,Cost,Currency,Alice,Bob

2026-11-01,Dinner,Dining out,900.00,INR,450.00,-450.00
2026-11-02,Bob paid Alice,Payment,450.00,INR,-450.00,450.00
2026-11-03,Odd one,General,abc,INR,0.00,0.00

2026-11-03,Total balance, , ,INR,0.00,0.00
`

it('reads expenses, payments and the rows it has to skip', () => {
  const read = parseSplitwise(EXPORT)
  expect(read).toMatchObject({ members: ['Alice', 'Bob'], currency: 'INR' })
  expect(read.expenses).toEqual([
    { description: 'Dinner', date: '2026-11-01', category: 'food', amountCents: 900_00, paidBy: 0, owed: [450_00, 450_00] },
  ])
  expect(read.payments).toEqual([{ from: 1, to: 0, amountCents: 450_00, date: '2026-11-02' }])
  expect(read.skipped).toEqual(['2026-11-03 Odd one: unreadable amounts'])
  expect(() => parseSplitwise('Name,Amount\nx,1')).toThrow('doesn’t look like a Splitwise export')
})

it('names the group after the file', () => {
  expect(groupNameOf('Flat_4B_2026-11-26_export.csv')).toBe('Flat 4B')
  expect(groupNameOf('goa-trip_2026-11-24_export.CSV')).toBe('goa-trip')
  expect(groupNameOf('export.csv')).toBe('')
  expect(groupNameOf('Goa trip.csv')).toBe('Goa trip')
})
