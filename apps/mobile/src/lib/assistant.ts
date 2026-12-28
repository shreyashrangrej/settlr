import type { Currency, CustomCategory, PaymentMethod } from '@settlr/shared/schemas'

import { categoryLook } from './category'
import { money, shortDate } from './format'
import { methodName } from './payment-method'

// The assistant's chat (app/assistant.tsx): what an edit changed, and the
// saved chats by when they were last used.

export type ExpenseLook = {
  description: string
  amountCents: number
  currency: Currency
  category: Parameters<typeof categoryLook>[0]['category']
  customCategory: CustomCategory | null
  date: string
  detail: string | null
  /** Missing on chats saved before it existed. */
  paymentMethod?: PaymentMethod | null
}

/** Each field an edit changed, before and after. */
export function changes(before: ExpenseLook, after: ExpenseLook, today: string) {
  const method = (e: ExpenseLook) => (e.paymentMethod ? methodName(e.paymentMethod) : 'Not set')
  const rows: Array<[label: string, before: string, after: string]> = [
    ['Name', before.description, after.description],
    ['Amount', money(before.amountCents, before.currency), money(after.amountCents, after.currency)],
    ['Category', categoryLook(before).name, categoryLook(after).name],
    ['Date', shortDate(before.date, today), shortDate(after.date, today)],
    ['Split', before.detail ?? 'None', after.detail ?? 'None'],
    ['Paid with', method(before), method(after)],
  ]
  return rows.filter(([, a, b]) => a !== b).map(([label, a, b]) => ({ label, before: a, after: b }))
}

/** Saved chats under Today, This week and Earlier, keeping their order. */
export function chatSections<T extends { updatedAt: number }>(chats: Array<T>, now: Date) {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const week = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6).getTime()
  const at = (c: T) => (c.updatedAt >= midnight ? 'Today' : c.updatedAt >= week ? 'This week' : 'Earlier')
  return (['Today', 'This week', 'Earlier'] as const)
    .map((title) => ({ title, chats: chats.filter((c) => at(c) === title) }))
    .filter((s) => s.chats.length > 0)
}
