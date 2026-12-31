import { z } from 'zod'

import { CURRENCIES } from './schemas'

// Bank accounts (convex/banks.ts): each keeps a balance, and what you pay
// by UPI from one comes off it.

export const BANK_NAME_MAX = 40
export const MAX_BANK_ACCOUNTS = 20
/** 1,000,000,000.00 either way. */
export const MAX_BALANCE_CENTS = 100_000_000_000

/** Typed text as a balance in cents: unlike an amount it may be zero, or overdrawn ("-250"). */
export function parseBalanceToCents(input: string): number | null {
  const text = input.replace(/[,\s]/g, '').replace(/^−/, '-')
  if (!/^-?\d+(\.\d{0,2})?$/.test(text)) return null
  // `|| 0`: "-0" is zero, not negative zero.
  return Math.round(Number(text) * 100) || 0
}

export const bankAccountForm = z.object({
  name: z.string().trim().min(1, 'Give the bank account a name.').max(BANK_NAME_MAX),
  // The last four digits, to tell two accounts at one bank apart.
  last4: z
    .string()
    .trim()
    .regex(/^(\d{4})?$/, 'Enter the last 4 digits, or leave it empty.'),
  currency: z.enum(CURRENCIES),
  balanceCents: z
    .number()
    .int()
    .min(-MAX_BALANCE_CENTS, 'That balance is too large.')
    .max(MAX_BALANCE_CENTS, 'That balance is too large.'),
})
export type BankAccountForm = z.infer<typeof bankAccountForm>
