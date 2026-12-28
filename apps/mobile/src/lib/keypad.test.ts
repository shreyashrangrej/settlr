import { describe, expect, it } from 'vitest'

import { amountCents, centsToAmount, cleanAmount, displayAmount, isSum, pressKey, type Key } from './keypad'

function type(keys: Array<Key>, start = '') {
  return keys.reduce(pressKey, start)
}

describe('the amount keypad', () => {
  it('builds whole amounts and turns them into cents', () => {
    const amount = type(['1', '2', '4', '0'])
    expect(amount).toBe('1240')
    expect(amountCents(amount)).toBe(124000)
  })

  it('takes at most two decimals', () => {
    expect(type(['1', '2', '.', '5', '0', '9'])).toBe('12.50')
    expect(amountCents('12.50')).toBe(1250)
    expect(amountCents('12.5')).toBe(1250)
  })

  it('ignores a second decimal point and starts "." as "0."', () => {
    expect(type(['.', '5', '.'])).toBe('0.5')
    expect(amountCents('0.5')).toBe(50)
  })

  it('replaces a leading zero instead of padding it', () => {
    expect(type(['0', '0', '7'])).toBe('7')
  })

  it('deletes the last key, and empty is zero', () => {
    expect(type(['9', '9', 'del'])).toBe('9')
    expect(type(['9', 'del', 'del'])).toBe('')
    expect(amountCents('')).toBe(0)
    expect(amountCents('4.')).toBe(400)
  })

  it('stops at the largest amount the backend takes, 1,000,000.00', () => {
    expect(type(['1', '0', '0', '0', '0', '0', '0', '0'])).toBe('1000000')
    expect(type(['1', '0', '0', '0', '0', '0', '0', '.', '5'])).toBe('1000000.')
    expect(type(['9', '9', '9', '9', '9', '9', '.', '9', '9'])).toBe('999999.99')
  })

  it('reads a typed decimal comma as the point, never as 100 times the amount', () => {
    expect(amountCents(cleanAmount('12,50'))).toBe(1250)
    expect(amountCents(cleanAmount('₹ 300'))).toBe(300_00)
    // Commas as thousands separators come out invalid (0), not wrong.
    expect(amountCents(cleanAmount('1,250.50'))).toBe(0)
  })

  it('groups digits for display, the Indian way for rupees', () => {
    expect(displayAmount('1234567', true)).toBe('12,34,567')
    expect(displayAmount('1234567', false)).toBe('1,234,567')
    expect(displayAmount('1200.5', false)).toBe('1,200.5')
    expect(displayAmount('', true)).toBe('0')
  })

  it('turns stored cents back into what the keypad shows', () => {
    expect(centsToAmount(620000)).toBe('6200')
    expect(centsToAmount(124050)).toBe('1240.5')
    expect(centsToAmount(1205)).toBe('12.05')
    expect(amountCents(centsToAmount(1205))).toBe(1205)
  })

  it('works out sums, ÷ and × first', () => {
    expect(amountCents(type(['5', '6', '+', '2', '8']))).toBe(84_00)
    expect(amountCents(type(['1', '0', '0', '−', '2', '×', '3']))).toBe(94_00)
    expect(amountCents(type(['1', '0', '÷', '4']))).toBe(2_50)
    expect(isSum('56+28')).toBe(true)
    expect(isSum('56')).toBe(false)
  })

  it('counts a sum that ends on a sign without it, and nothing or less as no amount', () => {
    expect(amountCents('56+')).toBe(56_00)
    expect(amountCents('5−8')).toBe(0)
    expect(amountCents('5÷0')).toBe(0)
  })

  it('starts sums with a number, and a second sign replaces the first', () => {
    expect(type(['+'])).toBe('')
    expect(type(['5', '+', '×'])).toBe('5×')
    expect(type(['5', '.', '+'])).toBe('5+')
    expect(type(['5', '+', 'del'])).toBe('5')
  })

  it('keeps each number of a sum to two decimals, and groups each for display', () => {
    expect(type(['1', '.', '2', '5', '9', '+', '.', '5', '.'])).toBe('1.25+0.5')
    expect(displayAmount('5400+1200.5', true)).toBe('5,400+1,200.5')
  })
})
