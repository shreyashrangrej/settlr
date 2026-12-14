import { describe, expect, it } from 'vitest'

import { methodChip, methodName, methodToSend } from './payment-method'

describe('payment methods', () => {
  it('names the chip after the method, or asks', () => {
    expect(methodChip(null)).toBe('Paid with…')
    expect(methodChip(undefined)).toBe('Paid with…')
    expect(methodChip('cash')).toBe('Paid with Cash')
    expect(methodChip('upi')).toBe('Paid with UPI')
    expect(methodChip('card')).toBe('Paid with card')
    expect(methodName('card')).toBe('Credit card')
  })

  it('only clears an edit’s method once the expense has loaded', () => {
    expect(methodToSend(null, false)).toBeUndefined()
    expect(methodToSend(null, true)).toBeNull()
    expect(methodToSend('upi', true)).toBe('upi')
  })
})
