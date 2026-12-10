import type { QueryCtx } from '../_generated/server'

/** A user's profile row, if they've saved one. */
export async function profileOf(ctx: QueryCtx, userId: string) {
  return await ctx.db
    .query('profiles')
    .withIndex('by_userId', (q) => q.eq('userId', userId))
    .unique()
}

/** The UPI ids of these users (those who've set one). */
export async function upiIds(ctx: QueryCtx, userIds: Array<string>) {
  const unique = [...new Set(userIds)]
  if (unique.length === 0) return new Map<string, string>()
  const profiles = await Promise.all(unique.map((userId) => profileOf(ctx, userId)))
  const result = new Map<string, string>()
  for (let i = 0; i < unique.length; i++) {
    const upiId = profiles[i]?.upiId
    if (upiId) result.set(unique[i], upiId)
  }
  return result
}
