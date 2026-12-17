import { z } from 'zod'

import { CURRENCIES, MAX_AMOUNT_CENTS } from './schemas'

// Credit cards (convex/creditCards.ts): each has a statement day, the day
// of the month its bill is generated, and a due day. Expenses paid with a
// card are added up per billing cycle: the days after one statement up to
// and including the next. Dates are `YYYY-MM-DD` strings; a day past the
// end of a short month falls on its last day (a 31st bills on 30 April).

export const CARD_NAME_MAX = 40
export const MAX_CREDIT_CARDS = 20

export const creditCardForm = z.object({
  name: z.string().trim().min(1, 'Give the card a name.').max(CARD_NAME_MAX),
  // The last four digits, to tell two cards from one bank apart.
  last4: z
    .string()
    .trim()
    .regex(/^(\d{4})?$/, 'Enter the last 4 digits, or leave it empty.'),
  statementDay: z.number().int().min(1).max(31),
  dueDay: z.number().int().min(1).max(31),
  currency: z.enum(CURRENCIES),
  limitCents: z
    .number()
    .int()
    .positive('Enter a limit greater than zero, or leave it empty.')
    .max(MAX_AMOUNT_CENTS, 'A limit can be at most 1,000,000.00.')
    .nullable(),
})
export type CreditCardForm = z.infer<typeof creditCardForm>

export type BillingCycle = {
  /** The first day of the cycle (the day after the last statement). */
  start: string
  /** The statement date: the day the bill is generated (inclusive). */
  end: string
  /** When the bill has to be paid. */
  due: string
}

function daysIn(month: string) {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

function shift(month: string, delta: number) {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 7)
}

/** `day` of `month` (YYYY-MM), moved back to the month's last day if it has fewer. */
export function dayOfMonth(month: string, day: number) {
  return `${month}-${String(Math.min(day, daysIn(month))).padStart(2, '0')}`
}

function nextDay(date: string) {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

/** The first `dueDay` after the statement date `end`. */
export function dueDate(end: string, dueDay: number) {
  const month = end.slice(0, 7)
  const same = dayOfMonth(month, dueDay)
  return same > end ? same : dayOfMonth(shift(month, 1), dueDay)
}

/**
 * The billing cycle `offset` cycles from the one `date` falls in: 0 is
 * the bill being built up (it's generated on `end`), -1 the last one
 * generated.
 */
export function billingCycle(
  date: string,
  card: { statementDay: number; dueDay: number },
  offset = 0,
): BillingCycle {
  const month = date.slice(0, 7)
  const thisMonths = dayOfMonth(month, card.statementDay)
  const endMonth = shift(date <= thisMonths ? month : shift(month, 1), offset)
  const end = dayOfMonth(endMonth, card.statementDay)
  const start = nextDay(dayOfMonth(shift(endMonth, -1), card.statementDay))
  return { start, end, due: dueDate(end, card.dueDay) }
}

/** "1st", "2nd", "23rd": a statement or due day as the forms show it. */
export function ordinal(day: number) {
  const tens = day % 100
  if (tens >= 11 && tens <= 13) return `${day}th`
  return `${day}${['th', 'st', 'nd', 'rd'][day % 10] ?? 'th'}`
}

/** How far a card's page goes back and forward, in bills from the next one. */
export const FIRST_BILL = -36
export const LAST_BILL = 12

/** A card page's `?bill=`: 0 is the next bill, -1 the last one, and so on. */
export const cardSearchSchema = z.object({
  bill: z.coerce.number().int().min(FIRST_BILL).max(LAST_BILL).default(0).catch(0),
})
