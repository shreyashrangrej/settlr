import { ordinal } from '@settlr/shared/cards'
import type { Currency } from '@settlr/shared/schemas'

import { money, shortDate } from './format'
import { amountCents } from './keypad'
import { methodChip, type PaymentMethod } from './payment-method'

// Credit cards (convex/creditCards.ts): expenses you paid with one add up
// to its next bill, which is generated on its statement day. The cycle math
// is shared with the backend (packages/shared/src/cards.ts).

export type CardName = { name: string; last4: string | null }
export type Totals = ReadonlyArray<{ currency: Currency; cents: number }>
export type Bill = { start: string; end: string; due: string; totals: Totals; count: number }

/** "Regalia ··4242", or just the name without the last digits. */
export function cardLabel(card: CardName) {
  return card.last4 ? `${card.name} ··${card.last4}` : card.name
}

/** The "Paid with" chip: the card's name once one of yours is picked. */
export function paidWithChip(method: PaymentMethod | null, card: CardName | null | undefined) {
  return method === 'card' && card ? `Paid with ${cardLabel(card)}` : methodChip(method)
}

/**
 * The card to send with an expense: the one picked, null for none, or
 * undefined to leave the server to keep what's there (someone else paid,
 * or an edit whose expense hasn't loaded yet).
 */
export function cardToSend(form: {
  youPaid: boolean
  method: PaymentMethod | null
  cardId: string | null
  editing: boolean
  loaded: boolean
}) {
  if (!form.youPaid || (form.editing && !form.loaded)) return undefined
  return form.method === 'card' ? form.cardId : null
}

/** "Bill on the 15th · due the 5th". */
export function cardDays(card: { statementDay: number; dueDay: number }) {
  return `Bill on the ${ordinal(card.statementDay)} · due the ${ordinal(card.dueDay)}`
}

/** What a bill is called, by how many cycles it is from the next one. */
export function billTitle(offset: number) {
  if (offset === 0) return 'Next bill so far'
  if (offset === -1) return 'Last bill'
  return offset < 0 ? 'Earlier bill' : 'Later bill'
}

/** "16 Nov – 15 Dec": the days a bill covers. */
export function billSpan(bill: { start: string; end: string }, today: string) {
  return `${shortDate(bill.start, today)} – ${shortDate(bill.end, today)}`
}

/** "Generates 15 Dec · due 5 Jan", in the past tense once it's happened. */
export function billDates(bill: { end: string; due: string }, today: string) {
  const made = bill.end >= today ? 'Generates' : 'Generated'
  const due = bill.due >= today ? 'due' : 'was due'
  return `${made} ${shortDate(bill.end, today)} · ${due} ${shortDate(bill.due, today)}`
}

/** The bill's total in the card's own currency (0 when nothing's on it). */
export function billCents(totals: Totals, currency: Currency) {
  return totals.find((t) => t.currency === currency)?.cents ?? 0
}

/** How much of the limit a bill uses, 0 to 1 and over; null without a limit. */
export function limitUsed(totals: Totals, card: { currency: Currency; limitCents: number | null }) {
  return card.limitCents ? billCents(totals, card.currency) / card.limitCents : null
}

/** "15% of the ₹10,000 limit", saying so when the bill has other currencies too. */
export function limitText(totals: Totals, card: { currency: Currency; limitCents: number | null }) {
  const used = limitUsed(totals, card)
  if (used === null || !card.limitCents) return ''
  const only = totals.some((t) => t.currency !== card.currency) ? ` (${card.currency} only)` : ''
  return `${Math.round(used * 100)}% of the ${money(card.limitCents, card.currency)} limit${only}`
}

/** Whether the last bill still needs paying: generated, not yet due, not empty. */
export function lastBillOpen(last: Bill, today: string) {
  return last.count > 0 && last.due >= today
}

/** Every card's totals added up per currency, biggest first. */
export function sumTotals(all: ReadonlyArray<Totals>) {
  const sums = new Map<Currency, number>()
  for (const totals of all) for (const t of totals) sums.set(t.currency, (sums.get(t.currency) ?? 0) + t.cents)
  return [...sums].map(([currency, cents]) => ({ currency, cents })).sort((a, b) => b.cents - a.cents)
}

/**
 * The limit field's text in cents: null when empty, NaN when it isn't an
 * amount. Commas are grouping ("1,00,000"): a limit is a whole amount.
 */
export function limitFromText(text: string) {
  if (!text.trim()) return null
  const plain = text.replace(/[,\s]/g, '')
  return /^\d+(\.\d{1,2})?$/.test(plain) ? amountCents(plain) || Number.NaN : Number.NaN
}
