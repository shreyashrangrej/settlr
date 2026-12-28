import { describe, expect, it } from 'vitest'

import { dueSoon, nextDate, repeatProblem } from './repeat'

describe('repeating expenses', () => {
  it('falls on the same day, or a short month’s last one', () => {
    expect(nextDate('2026-12-28', 'weekly')).toBe('2027-01-04')
    expect(nextDate('2026-12-31', 'monthly')).toBe('2027-01-31')
    expect(nextDate('2027-01-31', 'monthly')).toBe('2027-02-28')
    expect(nextDate('2028-02-29', 'yearly')).toBe('2029-02-28')
  })

  it('refuses the splits that can’t repeat', () => {
    expect(repeatProblem({ kind: 'personal' })).toBeNull()
    expect(repeatProblem({ kind: 'friend', split: 'full' })).toBeNull()
    expect(repeatProblem({ kind: 'friend', split: 'exact' })).toMatch(/equally or owed in full/)
    expect(repeatProblem({ kind: 'group', mode: 'equal', foreign: false })).toBeNull()
    expect(repeatProblem({ kind: 'group', mode: 'shares', foreign: false })).toMatch(/split equally/)
    expect(repeatProblem({ kind: 'group', mode: 'equal', foreign: true })).toMatch(/group’s currency/)
  })

  it('adds up what is due in the next 30 days, per currency, without the paused ones', () => {
    const row = { currency: 'INR', paused: false } as const
    const soon = dueSoon(
      [
        { ...row, description: 'Rent', amountCents: 20_000_00, nextDate: '2027-01-01', frequency: 'monthly' },
        // Dec 30, Jan 6, 13, 20 and 27.
        { ...row, description: 'Milk', amountCents: 200_00, nextDate: '2026-12-30', frequency: 'weekly' },
        { ...row, description: 'Netflix', amountCents: 10_00, currency: 'USD', nextDate: '2027-01-27', frequency: 'monthly' },
        { ...row, description: 'Gym', amountCents: 900_00, nextDate: '2027-01-02', frequency: 'monthly', paused: true },
        { ...row, description: 'Domain', amountCents: 900_00, nextDate: '2027-03-02', frequency: 'yearly' },
      ],
      '2026-12-28',
    )
    expect(soon.count).toBe(7)
    expect(soon.first?.description).toBe('Milk')
    expect(soon.totals).toEqual([['INR', 21_000_00], ['USD', 10_00]])
  })
})
