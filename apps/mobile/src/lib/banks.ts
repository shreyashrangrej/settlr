import type { Currency } from '@settlr/shared/schemas'

import { cardLabel, paidWithChip, sumTotals, type CardName } from './cards'
import { money } from './format'
import type { PaymentMethod } from './payment-method'

// Bank accounts (convex/banks.ts): each keeps a balance, and what you pay
// by UPI from one comes off it.

export type Bank = CardName & { id: string; currency: Currency; balanceCents: number }

/** "HDFC ··1234", or just the name without the last digits. */
export const bankLabel = cardLabel

/** What's in an account: "₹12,500", or "−₹250" when it's overdrawn. */
export function balanceText(cents: number, currency: Currency) {
  return `${cents < 0 ? '−' : ''}${money(cents, currency)}`
}

/** Every account's balance added up per currency: "₹12,500 + $40". */
export function allBalances(banks: ReadonlyArray<Bank>) {
  return sumTotals(banks.map((b) => [{ currency: b.currency, cents: b.balanceCents }]))
    .map((t) => balanceText(t.cents, t.currency))
    .join(' + ')
}

/** The accounts that can pay for something in one of these currencies. */
export function payable<B extends Bank>(banks: ReadonlyArray<B> | undefined, currencies: ReadonlyArray<Currency>) {
  return banks?.filter((b) => currencies.includes(b.currency))
}

type Choice<B> = {
  youPaid: boolean
  method: PaymentMethod | null
  bankId: string | null
  /** The accounts that can pay; undefined while they load. */
  banks: ReadonlyArray<B> | undefined
}

/** The account that's picked: only for UPI, only when you paid, and only one that can pay. */
export function pickedBank<B extends Bank>({ youPaid, method, bankId, banks }: Choice<B>) {
  return (youPaid && method === 'upi' && banks?.find((b) => b.id === bankId)) || null
}

/**
 * The account to send with an expense or payment: the one picked, null for
 * none, or undefined to leave the server to keep what's there (someone else
 * paid). One that was removed since, or is in another currency, goes as none.
 */
export function bankToSend(choice: Choice<Bank>) {
  if (!choice.youPaid) return undefined
  if (choice.method !== 'upi') return null
  return choice.banks ? (pickedBank(choice)?.id ?? null) : choice.bankId
}

/** The "Paid with" chip: the account's or card's name once one is picked. */
export function paidWith(method: PaymentMethod | null, card: CardName | null, bank: CardName | null) {
  return method === 'upi' && bank ? `Paid with ${bankLabel(bank)}` : paidWithChip(method, card)
}
