import { describe, expect, it, vi } from 'vitest'

vi.mock('expo-secure-store', () => ({ getItemAsync: vi.fn(), setItemAsync: vi.fn() }))

import { topMember, totalsText } from './family'

describe('totalsText', () => {
  it('joins each currency, in the order given', () => {
    expect(totalsText([{ currency: 'INR', cents: 45000 }, { currency: 'USD', cents: 1250 }])).toBe('₹450 + $12.50')
  })
  it('is empty with nothing spent', () => {
    expect(totalsText([])).toBe('')
  })
})

describe('topMember', () => {
  const mom = { name: 'Mom', totals: [{ currency: 'INR' as const, cents: 45000 }] }
  const dad = { name: 'Dad', totals: [{ currency: 'INR' as const, cents: 120000 }, { currency: 'USD' as const, cents: 900000 }] }
  const kid = { name: 'Kid', totals: [{ currency: 'USD' as const, cents: 5000 }] }

  it('picks the biggest in the main currency, not another one', () => {
    const top = topMember([mom, dad, kid], [{ currency: 'INR', cents: 165000 }, { currency: 'USD', cents: 905000 }])
    expect(top).toEqual({ member: dad, cents: 120000, currency: 'INR' })
  })
  it('is null when nothing was spent, or no one spent in the main currency', () => {
    expect(topMember([mom, dad], [])).toBeNull()
    expect(topMember([mom], [{ currency: 'EUR', cents: 100 }])).toBeNull()
  })
})
