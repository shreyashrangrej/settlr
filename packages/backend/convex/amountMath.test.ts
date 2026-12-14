import { describe, expect, test } from 'vitest'

import { evaluateAmountToCents, isAmountExpression } from '@settlr/shared/format'

// The expense dialog's amount box takes a sum ("56+28") as well as a number.
describe('amounts typed as a sum', () => {
  test('works out + - * / with the usual precedence and brackets', () => {
    expect(evaluateAmountToCents('56+28')).toBe(8400)
    expect(evaluateAmountToCents('56 + 28')).toBe(8400)
    expect(evaluateAmountToCents('100-12.5')).toBe(8750)
    expect(evaluateAmountToCents('2+3*4')).toBe(1400)
    expect(evaluateAmountToCents('(2+3)*4')).toBe(2000)
    expect(evaluateAmountToCents('1,200/3')).toBe(40000)
    expect(evaluateAmountToCents('120×3')).toBe(36000)
    expect(evaluateAmountToCents('90÷4')).toBe(2250)
    expect(evaluateAmountToCents('3x15')).toBe(4500)
    expect(evaluateAmountToCents('100-(-5)')).toBe(10500)
    // Left to right.
    expect(evaluateAmountToCents('100-50-20')).toBe(3000)
    expect(evaluateAmountToCents('100/2/5')).toBe(1000)
    // A trailing decimal point, and the − minus sign.
    expect(evaluateAmountToCents('10.+2')).toBe(1200)
    expect(evaluateAmountToCents('100−50')).toBe(5000)
  })

  test('rounds the total to cents', () => {
    expect(evaluateAmountToCents('100/3')).toBe(3333)
    expect(evaluateAmountToCents('0.1+0.2')).toBe(30)
    expect(evaluateAmountToCents('1.005*1')).toBe(101)
  })

  test('refuses what isn’t a sum, or a total of zero or less', () => {
    // Too big to be exact in cents, or so small it rounds to nothing.
    expect(evaluateAmountToCents('9999999999999999999999+1')).toBeNull()
    expect(evaluateAmountToCents('0.001+0.001')).toBeNull()
    expect(evaluateAmountToCents(`1${'+1'.repeat(60)}`)).toBeNull()
    for (const bad of ['56+', '+', '5//2', '10/0', '10-10', '5-20', '(5+2', '5+2)', '2^3', 'abc', '1e3+1', '']) {
      expect(evaluateAmountToCents(bad), bad).toBeNull()
    }
  })

  test('a plain number reads as before', () => {
    expect(evaluateAmountToCents('12.50')).toBe(1250)
    expect(evaluateAmountToCents('1,234.5')).toBe(123450)
    expect(evaluateAmountToCents('12.345')).toBeNull()
    expect(isAmountExpression('12.50')).toBe(false)
    expect(isAmountExpression('56+28')).toBe(true)
  })
})
