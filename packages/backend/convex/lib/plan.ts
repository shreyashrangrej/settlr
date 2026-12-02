import { ConvexError } from 'convex/values'

import type { QueryCtx } from '../_generated/server'

// Settlr Pro. Everything you need to split and settle up is free, with no
// cap on expenses; Pro is for what costs money to run (AI, emails) and
// power-user extras. A plan only limits what that person can do: anything
// a Pro member sets up in a group still works for everyone in it, and
// downgrading never deletes anything, you just can't add more.

/** Free AI uses per 30 days (Pro: `AI_PER_DAY`, see usage.ts). */
export const FREE_ASSISTANT_PER_MONTH = 10
export const FREE_SCANS_PER_MONTH = 5
/** How long a free account can restore a deleted expense (Pro: 30 days). */
export const FREE_RESTORE_DAYS = 7

/** Whether the user has Pro: a subscription that currently gives access. */
export async function isPro(ctx: QueryCtx, userId: string) {
  const rows = await ctx.db
    .query('subscriptions')
    .withIndex('by_userId', (q) => q.eq('userId', userId))
    .take(20)
  return rows.some((row) => row.access)
}

/**
 * Throws unless the user has Pro. `feature` starts the message, e.g.
 * "Recurring expenses are", and the web app turns any message that names
 * Settlr Pro into a toast with an Upgrade button.
 */
export async function requirePro(ctx: QueryCtx, userId: string, feature: string) {
  if (!(await isPro(ctx, userId))) throw new ConvexError(proMessage(feature))
}

export function proMessage(feature: string) {
  return `${feature} part of Settlr Pro.`
}
