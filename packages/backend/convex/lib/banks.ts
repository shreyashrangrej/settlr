import { ConvexError, v } from 'convex/values'

import { MAX_BANK_ACCOUNTS } from '@settlr/shared/banks'
import type { Currency, PaymentMethod } from '@settlr/shared/schemas'
import type { Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'

// Bank accounts (banks.ts) on expenses and settle-up payments:
// `bankAccountId` is the account of whoever paid, by UPI, and `bankCents`
// what it took off that account's balance, in the account's currency. So
// taking it back is always exact, whatever changed since. An account is
// private to its owner, so only the payer can pay from one.
//
// `paidFrom` works out what to save on the row; whoever writes the row then
// calls `moveBalances` in the same mutation, so the two never drift.

/**
 * The argument mutations take: one of your accounts (which also makes the
 * payment method 'upi'), null for none, or left out (older Android
 * releases, the assistant) to keep what's there.
 */
export const bankAccountArg = v.optional(v.union(v.id('bankAccounts'), v.null()))

/** What came out of a bank account, as rows carry it. */
export type FromBank = { bankAccountId?: Id<'bankAccounts'>; bankCents?: number }

const NONE = { bankAccountId: undefined, bankCents: undefined }

/** What was paid; `original` when it was paid in another currency than the group's. */
export type Charge = {
  currency: Currency
  amountCents: number
  original?: { currency: Currency; amountCents: number }
}

/** What `charge` takes off an account in `currency`, or null if it's in neither currency. */
function centsIn(currency: Currency, charge: Charge) {
  if (charge.currency === currency) return charge.amountCents
  return charge.original?.currency === currency ? charge.original.amountCents : null
}

/** Refuses a method that would take a payment off the payer's bank account. */
function keepsTheirBank(paymentMethod: PaymentMethod | undefined) {
  if (paymentMethod !== 'upi') {
    throw new ConvexError(
      'It came out of their bank account, so only whoever paid can change how it was paid.',
    )
  }
}

/**
 * The `bankAccountId` and `bankCents` to save. `payer` is whether the caller
 * paid; `stillPaidBy` the user who did when someone else edits it without
 * changing the payer: it stays on their account, for the new amount.
 */
export async function paidFrom(
  ctx: QueryCtx,
  userId: string,
  arg: Id<'bankAccounts'> | null | undefined,
  paymentMethod: PaymentMethod | undefined,
  charge: Charge,
  opts: { payer: boolean; existing?: FromBank; stillPaidBy?: string },
): Promise<{ bankAccountId: Id<'bankAccounts'> | undefined; bankCents: number | undefined }> {
  if (arg) {
    const bank = await ctx.db.get('bankAccounts', arg)
    if (!bank || bank.userId !== userId) throw new ConvexError('That bank account doesn’t exist.')
    if (!opts.payer) throw new ConvexError('Only whoever paid can say which bank it came from.')
    const bankCents = centsIn(bank.currency, charge)
    if (bankCents === null) {
      throw new ConvexError(
        `${bank.name} is in ${bank.currency}, so it can’t pay for something in ${charge.currency}.`,
      )
    }
    return { bankAccountId: bank._id, bankCents }
  }
  const saved = opts.existing?.bankAccountId
  if (!saved) return NONE
  const bank = await ctx.db.get('bankAccounts', saved)
  if (!bank || bank.userId !== (opts.payer ? userId : opts.stillPaidBy)) return NONE
  if (!opts.payer) keepsTheirBank(paymentMethod)
  else if (arg === null || paymentMethod !== 'upi') return NONE
  // Now in a currency the account isn't in: it can't have come from there.
  const bankCents = centsIn(bank.currency, charge)
  return bankCents === null ? NONE : { bankAccountId: bank._id, bankCents }
}

/** A row's bank fields with the user who paid it (undefined if they aren't on Settlr). */
export type Moved = FromBank & { owner: string | undefined }

/**
 * Puts what `before` took back on its account's balance, and takes `after`
 * off its own; null for a row that's new or gone. An account that was
 * removed, or whose owner isn't the row's payer any more (a group member
 * who was taken out, say), is left as it is.
 */
export async function moveBalances(ctx: MutationCtx, before: Moved | null, after: Moved | null) {
  for (const [row, sign] of [[before, 1], [after, -1]] as const) {
    if (!row?.bankAccountId || !row.bankCents) continue
    const bank = await ctx.db.get('bankAccounts', row.bankAccountId)
    if (!bank || bank.userId !== row.owner) continue
    await ctx.db.patch('bankAccounts', bank._id, {
      balanceCents: bank.balanceCents + sign * row.bankCents,
    })
  }
}

/** A user's accounts, by name. */
export async function banksOf(ctx: QueryCtx, userId: string) {
  const rows = await ctx.db
    .query('bankAccounts')
    .withIndex('by_userId', (q) => q.eq('userId', userId))
    .take(MAX_BANK_ACCOUNTS)
  return rows.sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }))
}

/**
 * Which of these rows' accounts are the caller's. Being the payer isn't
 * enough to see one: a group member can be linked to someone else later.
 */
export async function ownBanks(
  ctx: QueryCtx,
  userId: string,
  rows: Array<FromBank>,
): Promise<Set<Id<'bankAccounts'>>> {
  if (!rows.some((r) => r.bankAccountId)) return new Set()
  return new Set((await banksOf(ctx, userId)).map((b) => b._id))
}
