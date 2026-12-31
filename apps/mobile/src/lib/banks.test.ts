import { describe, expect, it } from 'vitest'

import { allBalances, balanceText, bankLabel, bankToSend, paidWith, payable, pickedBank } from './banks'

const hdfc = { id: 'b1', name: 'HDFC', last4: '1234', currency: 'INR' as const, balanceCents: 1250000 }
const sbi = { id: 'b2', name: 'SBI', last4: null, currency: 'INR' as const, balanceCents: -25050 }
const chase = { id: 'b3', name: 'Chase', last4: null, currency: 'USD' as const, balanceCents: 4000 }

describe('bank accounts', () => {
  it('names an account and shows its balance, overdrawn with a minus', () => {
    expect(bankLabel(hdfc)).toBe('HDFC ··1234')
    expect(bankLabel(sbi)).toBe('SBI')
    expect(balanceText(1250000, 'INR')).toBe('₹12,500')
    expect(balanceText(0, 'INR')).toBe('₹0')
    expect(balanceText(-25050, 'INR')).toBe('−₹250.50')
  })

  it('adds balances up per currency, overdrawn ones taken off', () => {
    expect(allBalances([hdfc, sbi, chase])).toBe('₹12,249.50 + $40')
    expect(allBalances([sbi])).toBe('−₹250.50')
    expect(allBalances([])).toBe('')
  })

  it('offers only accounts in the currency paid in', () => {
    expect(payable([hdfc, sbi, chase], ['INR'])).toEqual([hdfc, sbi])
    // A group expense paid in another currency can come from either.
    expect(payable([hdfc, chase], ['INR', 'USD'])).toEqual([hdfc, chase])
    expect(payable([hdfc], ['EUR'])).toEqual([])
    expect(payable(undefined, ['INR'])).toBeUndefined()
  })

  it('sends the account only when you paid by UPI from one that can pay', () => {
    const base = { youPaid: true, method: 'upi' as const, bankId: 'b1', banks: [hdfc, sbi] }
    expect(pickedBank(base)).toBe(hdfc)
    expect(bankToSend(base)).toBe('b1')
    // Another method, or none picked, clears it.
    expect(bankToSend({ ...base, method: 'cash' })).toBeNull()
    expect(bankToSend({ ...base, method: null })).toBeNull()
    expect(bankToSend({ ...base, bankId: null })).toBeNull()
    // Removed since, or the currency changed: it can't pay.
    expect(pickedBank({ ...base, banks: [chase] })).toBeNull()
    expect(bankToSend({ ...base, banks: [chase] })).toBeNull()
    // Not loaded yet: what was picked is trusted.
    expect(pickedBank({ ...base, banks: undefined })).toBeNull()
    expect(bankToSend({ ...base, banks: undefined })).toBe('b1')
    // Someone else paid: the server keeps the payer's.
    expect(pickedBank({ ...base, youPaid: false })).toBeNull()
    expect(bankToSend({ ...base, youPaid: false })).toBeUndefined()
  })

  it('puts the picked account or card on the Paid with chip', () => {
    expect(paidWith('upi', null, hdfc)).toBe('Paid with HDFC ··1234')
    expect(paidWith('upi', null, null)).toBe('Paid with UPI')
    expect(paidWith('card', { name: 'Regalia', last4: null }, null)).toBe('Paid with Regalia')
    expect(paidWith('cash', null, hdfc)).toBe('Paid with Cash')
    expect(paidWith(null, null, null)).toBe('Paid with…')
  })
})
