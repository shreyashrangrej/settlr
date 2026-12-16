import { ConvexError, v } from 'convex/values'

import type { PaymentMethod } from '@settlr/shared/schemas'
import type { Id } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'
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

/**
 * The `paymentMethod` and `creditCardId` to save. `payer` is whether the
 * caller paid it; `keepOthers` whether a card the payer put on it stays
 * when someone else edits it (a group expense whose payer didn't change).
 */
export async function paidWith(
  ctx: QueryCtx,
  userId: string,
  args: { paymentMethod?: PaymentMethod | null; creditCardId?: Id<'creditCards'> | null },
  opts: {
    payer: boolean
    existing?: { paymentMethod?: PaymentMethod; creditCardId?: Id<'creditCards'> }
    keepOthers?: boolean
  },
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
  if (paymentMethod !== 'card' || !existing?.creditCardId) {
    return { paymentMethod, creditCardId: undefined }
  }
  // Someone else paid: their card is theirs to change.
  if (!opts.payer) {
    return { paymentMethod, creditCardId: opts.keepOthers ? existing.creditCardId : undefined }
  }
  if (args.creditCardId === null) return { paymentMethod, creditCardId: undefined }
  // Left out: keep it, if it's still the caller's (the payer may have changed).
  const card = await ctx.db.get('creditCards', existing.creditCardId)
  return { paymentMethod, creditCardId: card?.userId === userId ? card._id : undefined }
}
