'use client'

import { useEffect, useState } from 'react'

import { readPreferences } from '#/lib/preferences'
import type { Friend, FriendEntry, Group, GroupExpense, PersonalMonth } from '#/lib/types'
import type { Currency } from '@settlr/shared/schemas'

export type PersonalExpense = PersonalMonth['items'][number]
export type FamilyMemberTag = { id: string; name: string }
export type FriendExpense = Extract<FriendEntry, { kind: 'expense' }>

/**
 * Where an expense lives, and the expense when editing one: just yours, one
 * on one with a friend, or in a group. The form is the same for all three;
 * only who paid and how it's split differ.
 */
export type ExpenseTarget =
  | {
      kind: 'personal'
      expense?: PersonalExpense
      /** The month on screen, so a new expense saved to another one can say where it went. */
      month?: string
      /** A new expense for this family member (from their page). */
      familyMember?: FamilyMemberTag
      /** A new expense paid with this credit card (from its page). */
      creditCardId?: string
      /** Or by UPI from this bank account (from its page). */
      bankAccountId?: string
      /** A new expense's currency, instead of the one picked in Settings. */
      currency?: Currency
    }
  | { kind: 'friend'; friend: Friend; expense?: FriendExpense }
  | { kind: 'group'; group: Group; expense?: GroupExpense }

// A friend's expenses start in a currency you already have a balance with
// them in, else the one picked in Settings (read after hydration).
export function useFriendCurrency(friend: Friend, initial?: Currency) {
  const fromBalance = Object.keys(friend.balances)[0] as Currency | undefined
  const [currency, setCurrency] = useState<Currency>(initial ?? fromBalance ?? 'USD')
  useEffect(() => {
    if (!initial && !fromBalance) setCurrency(readPreferences().defaultCurrency)
  }, [initial, fromBalance])
  return [currency, setCurrency] as const
}
