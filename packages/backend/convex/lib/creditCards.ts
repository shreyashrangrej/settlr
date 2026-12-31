import { ConvexError, v } from 'convex/values'

import { MAX_CREDIT_CARDS } from '@settlr/shared/cards'
import type { PaymentMethod } from '@settlr/shared/schemas'
import type { Id } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'
import { paidFrom, type Charge, type FromBank } from './banks'
import * as input from './input'

// Credit cards (creditCards.ts) on expenses: `creditCardId` is the card of
// whoever paid. A card is private to its owner, so only the payer can put
// an expense on one, and a group member editing someone else's expense
// leaves their card alone.

/**
 * The argument expense mutations take: one of your cards (which also makes
 * the payment method 'card'), null for none, or left out (older Android
 * releases, the assistant) to keep what the expense has.
 */
export const creditCardArg = v.optional(v.union(v.id('creditCards'), v.null()))

const THEIR_CARD =
  'It’s on their credit card, so only whoever paid can change how it was paid.'

/**
 * How it was paid, to save: the `paymentMethod`, and the credit card or the
 * bank account (lib/banks.ts; `charge` is what came out of it, which the
 * caller takes off its balance with `moveBalances`). `payer` is whether the
 * caller paid it; `stillPaidBy` the user who did when someone else edits it
 * without changing the payer (a group expense). If it's on that user's
 * card it stays there, and how it was paid can't be changed.
 */
export async function paidWith(
  ctx: QueryCtx,
  userId: string,
  args: PaidWithArgs,
  charge: Charge,
  opts: {
    payer: boolean
    existing?: { paymentMethod?: PaymentMethod; creditCardId?: Id<'creditCards'> } & FromBank
    stillPaidBy?: string
  },
) {
  if (args.creditCardId && args.bankAccountId) {
    throw new ConvexError('Pick a credit card or a bank account, not both.')
  }
  const by = await onCard(
    ctx,
    userId,
    args.bankAccountId ? { ...args, paymentMethod: 'upi' } : args,
    opts,
  )
  return {
    ...by,
    ...(await paidFrom(ctx, userId, args.bankAccountId, by.paymentMethod, charge, opts)),
  }
}

type PaidWithArgs = {
  paymentMethod?: PaymentMethod | null
  creditCardId?: Id<'creditCards'> | null
  bankAccountId?: Id<'bankAccounts'> | null
}

// `paidWith` for the method and the card.
async function onCard(
  ctx: QueryCtx,
  userId: string,
  args: PaidWithArgs,
  opts: Parameters<typeof paidWith>[4],
): Promise<{ paymentMethod: PaymentMethod | undefined; creditCardId: Id<'creditCards'> | undefined }> {
  const { existing } = opts
  if (args.creditCardId) {
    const card = await ctx.db.get('creditCards', args.creditCardId)
    if (!card || card.userId !== userId) throw new ConvexError('That card doesn’t exist.')
    if (!opts.payer) {
      throw new ConvexError('Only whoever paid can put an expense on their card.')
    }
    return { paymentMethod: 'card', creditCardId: card._id }
  }
  const paymentMethod = input.paymentMethod(args.paymentMethod, existing?.paymentMethod)
  if (!existing?.creditCardId) return { paymentMethod, creditCardId: undefined }
  const card = await ctx.db.get('creditCards', existing.creditCardId)
  if (!opts.payer) {
    // Not the payer's card (they changed, or the member is someone else now).
    if (!card || card.userId !== opts.stillPaidBy) return { paymentMethod, creditCardId: undefined }
    keepsTheirCard(paymentMethod)
    return { paymentMethod, creditCardId: card._id }
  }
  // Yours: left out keeps it, if it's still yours (the payer may have changed).
  const keep = paymentMethod === 'card' && args.creditCardId !== null && card?.userId === userId
  return { paymentMethod, creditCardId: keep ? card._id : undefined }
}

/** Refuses a method that would take an expense off the payer's card. */
export function keepsTheirCard(paymentMethod: PaymentMethod | undefined) {
  if (paymentMethod !== 'card') throw new ConvexError(THEIR_CARD)
}

/**
 * Which of these expenses' cards are the caller's. Being the payer isn't
 * enough to see one: a group member can be linked to someone else later.
 */
export async function ownCards(
  ctx: QueryCtx,
  userId: string,
  expenses: Array<{ creditCardId?: Id<'creditCards'> }>,
): Promise<Set<Id<'creditCards'>>> {
  if (!expenses.some((e) => e.creditCardId)) return new Set()
  const cards = await ctx.db
    .query('creditCards')
    .withIndex('by_userId', (q) => q.eq('userId', userId))
    .take(MAX_CREDIT_CARDS)
  return new Set(cards.map((c) => c._id))
}
