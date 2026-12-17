import { describe, expect, it } from 'vitest'

import {
  billCents,
  billDates,
  billSpan,
  billTitle,
  cardDays,
  cardLabel,
  cardToSend,
  lastBillOpen,
  limitFromText,
  limitText,
  limitUsed,
  paidWithChip,
  sumTotals,
} from './cards'

const regalia = { name: 'Regalia', last4: '4242' }

describe('credit cards', () => {
  it('names a card with its last digits when it has them', () => {
    expect(cardLabel(regalia)).toBe('Regalia ··4242')
    expect(cardLabel({ name: 'Amex', last4: null })).toBe('Amex')
    expect(cardDays({ statementDay: 1, dueDay: 22 })).toBe('Bill on the 1st · due the 22nd')
  })

  it('puts the picked card on the Paid with chip', () => {
    expect(paidWithChip('card', regalia)).toBe('Paid with Regalia ··4242')
    expect(paidWithChip('card', null)).toBe('Paid with card')
    expect(paidWithChip('upi', regalia)).toBe('Paid with UPI')
    expect(paidWithChip(null, undefined)).toBe('Paid with…')
  })

  it('only sends a card when you paid, and clears it when you switch away', () => {
    const base = { youPaid: true, method: 'card' as const, cardId: 'c1', editing: false, loaded: false }
    expect(cardToSend(base)).toBe('c1')
    expect(cardToSend({ ...base, method: 'cash' })).toBeNull()
    expect(cardToSend({ ...base, method: null })).toBeNull()
    expect(cardToSend({ ...base, cardId: null })).toBeNull()
    // Someone else paid: the server keeps (or drops) the payer's card.
    expect(cardToSend({ ...base, youPaid: false })).toBeUndefined()
    // An edit sends it only once the expense has loaded.
    expect(cardToSend({ ...base, editing: true })).toBeUndefined()
    expect(cardToSend({ ...base, editing: true, loaded: true })).toBe('c1')
  })

  it('names and dates the bills', () => {
    expect(billTitle(0)).toBe('Next bill so far')
    expect(billTitle(-1)).toBe('Last bill')
    expect(billTitle(-3)).toBe('Earlier bill')
    expect(billTitle(1)).toBe('Later bill')
    const bill = { start: '2026-11-16', end: '2026-12-15', due: '2027-01-05' }
    expect(billSpan(bill, '2026-12-10')).toBe('16 Nov – 15 Dec')
    expect(billDates(bill, '2026-12-10')).toBe('Generates 15 Dec · due 5 Jan 2027')
    expect(billDates(bill, '2026-12-20')).toBe('Generated 15 Dec · due 5 Jan 2027')
    expect(billDates(bill, '2027-01-06')).toBe('Generated 15 Dec 2026 · was due 5 Jan')
  })

  it('adds up bills and the limit in the card’s currency', () => {
    const totals = [
      { currency: 'INR' as const, cents: 150000 },
      { currency: 'USD' as const, cents: 80000 },
    ]
    expect(billCents(totals, 'INR')).toBe(150000)
    expect(billCents(totals, 'EUR')).toBe(0)
    expect(limitUsed(totals, { currency: 'INR', limitCents: 1000000 })).toBe(0.15)
    expect(limitUsed(totals, { currency: 'INR', limitCents: null })).toBeNull()
    expect(limitText(totals, { currency: 'INR', limitCents: 1000000 })).toBe('15% of the ₹10,000 limit (INR only)')
    expect(limitText(totals.slice(0, 1), { currency: 'INR', limitCents: 1000000 })).toBe('15% of the ₹10,000 limit')
    expect(limitText(totals, { currency: 'INR', limitCents: null })).toBe('')
    expect(sumTotals([totals, [{ currency: 'USD', cents: 30000 }]])).toEqual([
      { currency: 'INR', cents: 150000 },
      { currency: 'USD', cents: 110000 },
    ])
  })

  it('says a last bill is open until it’s due, if anything was on it', () => {
    const last = { start: '2026-10-16', end: '2026-11-15', due: '2026-12-05', totals: [], count: 2 }
    expect(lastBillOpen(last, '2026-12-05')).toBe(true)
    expect(lastBillOpen(last, '2026-12-06')).toBe(false)
    expect(lastBillOpen({ ...last, count: 0 }, '2026-12-01')).toBe(false)
  })

  it('reads the limit field', () => {
    expect(limitFromText('')).toBeNull()
    expect(limitFromText(' 1,00,000 ')).toBe(10000000)
    expect(limitFromText('0')).toBeNaN()
    expect(limitFromText('100000')).toBe(10000000)
    expect(limitFromText('2500.5')).toBe(250050)
    expect(limitFromText('abc')).toBeNaN()
    // Not quietly read as 50 or 1000.
    expect(limitFromText('50k')).toBeNaN()
    expect(limitFromText('-1000')).toBeNaN()
  })
})
