import type { Category, Currency, CustomCategory } from '@settlr/shared/schemas'

import type { FriendSplit, GroupSplit, PaidIn } from './expense-form'
import type { PaymentMethod } from './payment-method'
import type { Target } from './prefs'
import type { Receipt } from './receipt-file'

// Adding an expense closes the sheet at once and saves behind it. If the
// server then refuses, the sheet opens again with everything that was typed
// and the reason: it's handed over here (`/add?refused=1`).

export type TypedExpense = {
  target: Target
  amount: string
  description: string
  category: Category
  customCategory: CustomCategory | null
  date: string
  currency: Currency
  groupSplit: GroupSplit | null
  friendSplit: FriendSplit
  paymentMethod: PaymentMethod | null
  cardId: string | null
  bankId: string | null
  forMember: { id: string; name: string } | null
  tags: Array<string>
  receipt: Receipt | null
  paidIn: PaidIn | null
}

type Refused = { typed: TypedExpense; reason: string }

let waiting: Refused | null = null

export function giveBack(typed: TypedExpense, reason: string) {
  waiting = { typed, reason }
}

/** What was refused, once: the sheet that takes it has it from then on. */
export function takeBack(): Refused | null {
  const refused = waiting
  waiting = null
  return refused
}
