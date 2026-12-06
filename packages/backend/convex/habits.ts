import { v } from 'convex/values'

import { query } from './_generated/server'
import { requireUser } from './lib/auth'
import { snapshotOf } from './lib/categories'
import { habitKey } from './lib/habits'

// "Remembers what you usually do": as you type a description, what you did
// last time with one like it (lib/habits.ts records it). Suggestions from
// the same place (this group, this friend, personal) come first and carry
// the split; ones from elsewhere only carry the category. No AI involved.

const MAX_SUGGESTIONS = 3

/** Up to three suggestions for a description being typed at `target`. */
export const suggest = query({
  args: {
    // 'personal', 'friend:<id>' or 'group:<id>'.
    target: v.string(),
    q: v.string(),
  },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const q = args.q.trim().slice(0, 60)
    if (q.length < 2) return []
    const rows = await ctx.db
      .query('habits')
      .withSearchIndex('search_description', (s) => s.search('description', q).eq('userId', userId))
      .take(20)
    const ranked = rows.sort(
      (a, b) =>
        Number(b.target === args.target) - Number(a.target === args.target) ||
        b.count - a.count ||
        b.lastUsedAt - a.lastUsedAt,
    )
    const seen = new Set<string>()
    const typed = habitKey(q)
    const result = []
    for (const row of ranked) {
      if (seen.has(row.key)) continue
      seen.add(row.key)
      const here = row.target === args.target
      // Typed in full and nothing more to offer from elsewhere.
      if (row.key === typed && !here) continue
      const custom = row.customCategoryId ? await ctx.db.get('categories', row.customCategoryId) : null
      result.push({
        description: row.description,
        category: row.category,
        customCategory: custom && custom.userId === userId ? snapshotOf(custom) : null,
        // Same place: how you split it last time.
        here,
        paidBy: here ? (row.paidBy ?? null) : null,
        split: here ? (row.split ?? null) : null,
        splitAmong: here ? (row.splitAmong ?? null) : null,
        count: row.count,
      })
      if (result.length >= MAX_SUGGESTIONS) break
    }
    return result
  },
})
