import { evaluateAmountToCents } from '@settlr/shared/format'
import { MAX_AMOUNT_CENTS } from '@settlr/shared/schemas'

// The amount typed on Add expense's keypad, kept as the string shown
// ("1240.5", or a sum: "5400+800"), never a float. Every currency has two
// decimals. Sums are worked out by the same code as the website's.

export const OPERATORS = ['÷', '×', '−', '+'] as const
export type Operator = (typeof OPERATORS)[number]
export type Key = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '.' | 'del' | Operator

/** Longer than any bill needs, and short enough to stay on the screen. */
const MAX_LENGTH = 40

export const isOperator = (key: string | undefined): key is Operator => (OPERATORS as ReadonlyArray<string | undefined>).includes(key)

/** Whether it's a sum being typed ("56+28") rather than one number. */
export function isSum(amount: string) {
  return /[÷×−+]/.test(amount)
}

export function pressKey(amount: string, key: Key): string {
  if (key === 'del') return amount.slice(0, -1)
  if (isOperator(key)) {
    // A sum starts with a number, and a second sign replaces the first.
    const before = amount.replace(/[.÷×−+]$/, '')
    return before && before.length < MAX_LENGTH ? before + key : amount
  }
  const at = Math.max(...OPERATORS.map((op) => amount.lastIndexOf(op))) + 1
  if (amount.length >= MAX_LENGTH) return amount
  return amount.slice(0, at) + pressDigit(amount.slice(at), key)
}

function pressDigit(number: string, key: Exclude<Key, 'del' | Operator>): string {
  if (key === '.') {
    if (number.includes('.')) return number
    return (number || '0') + '.'
  }
  const [whole = '', fraction] = number.split('.')
  if (fraction !== undefined && fraction.length >= 2) return number
  if (whole === '0' && fraction === undefined) return key
  const next = number + key
  return amountCents(next) > MAX_AMOUNT_CENTS ? number : next
}

/** What's typed in an amount field, kept to digits and one kind of point. */
export function cleanAmount(text: string) {
  // Keyboards in many languages type "12,50"; read that comma as the point.
  return text.replace(',', '.').replace(/[^0-9.]/g, '')
}

/**
 * The amount in cents, or 0 while it's empty, just "0." or a sum that
 * doesn't come to more than nothing. "56+" is still 56.
 */
export function amountCents(amount: string) {
  const typed = amount.replace(/[÷×−+]$/, '').replace(/\.$/, '')
  if (!typed) return 0
  return evaluateAmountToCents(typed) ?? 0
}

/** The typed amount with grouping for display: "12,400.5". INR groups the Indian way. */
export function displayAmount(amount: string, indian: boolean) {
  if (!amount) return '0'
  return amount
    .split(/([÷×−+])/)
    .map((part) => (part === '' || isOperator(part) ? part : grouped(part, indian)))
    .join('')
}

function grouped(number: string, indian: boolean) {
  const [whole = '0', fraction] = number.split('.')
  const out = Number(whole).toLocaleString(indian ? 'en-IN' : 'en-US')
  return fraction === undefined ? out : `${out}.${fraction}`
}

/** Cents back to keypad text: 124050 → "1240.5", 6200 → "62". */
export function centsToAmount(cents: number) {
  const whole = Math.floor(cents / 100)
  const fraction = cents % 100
  if (fraction === 0) return String(whole)
  return `${whole}.${String(fraction).padStart(2, '0').replace(/0$/, '')}`
}
