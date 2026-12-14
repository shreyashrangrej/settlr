import { PAYMENT_METHOD_LABELS, PAYMENT_METHODS, type PaymentMethod } from '@settlr/shared/schemas'

// How an expense or a settle-up payment was paid: cash, UPI or a credit
// card. Optional; unset, nothing is shown.

export { PAYMENT_METHODS, type PaymentMethod }

/** What the "Paid with" chip says. */
export function methodChip(method: PaymentMethod | null | undefined) {
  return method ? `Paid with ${method === 'card' ? 'card' : PAYMENT_METHOD_LABELS[method]}` : 'Paid with…'
}

/** A method's name in a list or a badge: "Cash", "UPI", "Credit card". */
export function methodName(method: PaymentMethod) {
  return PAYMENT_METHOD_LABELS[method]
}

/**
 * The method to send when saving an edit: what was picked, or null to clear
 * it. (Left out, the server keeps what's there; once the form has loaded
 * the expense, it always knows, so it sends it.)
 */
export function methodToSend(picked: PaymentMethod | null, loaded: boolean) {
  return loaded ? picked : undefined
}
