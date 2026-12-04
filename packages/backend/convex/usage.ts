import { ConvexError, v } from 'convex/values'

import { internalMutation, type MutationCtx } from './_generated/server'
import { requireUser } from './lib/auth'
import { FREE_ASSISTANT_PER_MONTH, FREE_SCANS_PER_MONTH, isPro } from './lib/plan'

// Caps on things that cost money or reach other people's inboxes: AI calls,
// reminder emails and sign-in codes. Each key gets a fixed window.

export const HOUR = 60 * 60 * 1000
export const DAY = 24 * HOUR
// Free accounts' AI allowance runs in 30-day windows.
export const MONTH = 30 * DAY
export const AI_PER_DAY = 100
export const REMINDER_EMAILS_PER_DAY = 20
// Across every account, so free accounts can't add up to a spam run.
export const REMINDER_EMAILS_PER_DAY_TOTAL = 500
export const COMMENTS_PER_HOUR = 60
export const FRIEND_REQUESTS_PER_DAY = 30
export const GROUP_INVITES_PER_DAY = 30
// Emails telling someone about a friend request or a group invite, across
// every account (each sender is held to the caps above).
export const INVITE_EMAILS_PER_DAY_TOTAL = 500
const SIGN_IN_CODES_PER_HOUR = 5

/**
 * Counts one use of `key`, or returns false (counting nothing) once `max`
 * uses fall in the current window.
 */
export async function withinLimit(ctx: MutationCtx, key: string, max: number, windowMs: number) {
  const now = Date.now()
  const row = await ctx.db
    .query('usage')
    .withIndex('by_key', (q) => q.eq('key', key))
    .unique()
  if (!row) {
    await ctx.db.insert('usage', { key, windowStart: now, count: 1 })
    return true
  }
  if (now - row.windowStart >= windowMs) {
    await ctx.db.patch('usage', row._id, { windowStart: now, count: 1 })
    return true
  }
  if (row.count >= max) return false
  await ctx.db.patch('usage', row._id, { count: row.count + 1 })
  return true
}

/**
 * Counts an assistant message or a receipt scan; throws past the cap. Pro
 * gets `AI_PER_DAY` of both together; free accounts a few of each a month.
 */
export const ai = internalMutation({
  args: { kind: v.optional(v.union(v.literal('chat'), v.literal('scan'))) },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const kind = args.kind ?? 'chat'
    if (!(await isPro(ctx, userId))) {
      const free = kind === 'chat' ? FREE_ASSISTANT_PER_MONTH : FREE_SCANS_PER_MONTH
      if (!(await withinLimit(ctx, `ai-free-${kind}:${userId}`, free, MONTH))) {
        throw new ConvexError(
          kind === 'chat'
            ? `You’ve used this month’s ${free} free assistant messages. Unlimited use is part of Settlr Pro.`
            : `You’ve used this month’s ${free} free receipt scans. Unlimited scanning is part of Settlr Pro.`,
        )
      }
    }
    if (!(await withinLimit(ctx, `ai:${userId}`, AI_PER_DAY, DAY))) {
      throw new ConvexError(`You’ve used the AI ${AI_PER_DAY} times today. Try again tomorrow.`)
    }
    return null
  },
})

/** Whether another sign-in code may be emailed to `email` this hour. */
export const signInCode = internalMutation({
  args: { email: v.string() },
  // Rows whose window has ended are cleared daily (retention.ts).
  handler: async (ctx, args) =>
    await withinLimit(ctx, `signin:${args.email.toLowerCase()}`, SIGN_IN_CODES_PER_HOUR, HOUR),
})
