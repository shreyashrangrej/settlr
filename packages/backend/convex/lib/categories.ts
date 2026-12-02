import { ConvexError, v } from 'convex/values'

import type { Category } from '@settlr/shared/schemas'
import type { Doc, Id } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'
import type { CustomCategorySnapshot } from './validators'

// Expenses in one of your own categories keep the built-in category
// 'other' (what clients that don't know it show) and a copy of it,
// `customCategory`, which categories.ts keeps current.

/**
 * The argument expense mutations take: one of your categories, null for
 * none, or left out (older clients) to keep what the expense has.
 */
export const customCategoryArg = v.optional(v.union(v.id('categories'), v.null()))

export function snapshotOf(row: Doc<'categories'>): CustomCategorySnapshot {
  return { id: row._id, name: row.name, icon: row.icon, hue: row.hue }
}

type Saved = { category: Category; customCategory?: CustomCategorySnapshot }

/**
 * The category fields to save on an expense. A custom category must be the
 * caller's own, except the one the expense already has: someone else in the
 * group (or the friend whose copy it is) may keep it while editing.
 */
export async function categoryFields(
  ctx: QueryCtx,
  userId: string,
  args: { category: Category; customCategoryId?: Id<'categories'> | null },
  existing?: Saved,
): Promise<{ category: Category; customCategory: CustomCategorySnapshot | undefined }> {
  const id = args.customCategoryId
  if (id === undefined) {
    // An older client shows a custom category as 'other'; keep it unless
    // they picked another category.
    const keep = existing?.customCategory && args.category === existing.category
    return keep
      ? { category: existing.category, customCategory: existing.customCategory }
      : { category: args.category, customCategory: undefined }
  }
  if (id === null) return { category: args.category, customCategory: undefined }
  if (existing?.customCategory?.id === id) {
    return { category: 'other', customCategory: existing.customCategory }
  }
  const row = await ctx.db.get('categories', id)
  if (!row || row.userId !== userId) throw new ConvexError('That category doesn’t exist.')
  return { category: 'other', customCategory: snapshotOf(row) }
}

/**
 * A copy kept somewhere that isn't updated when the category changes (the
 * trash), brought up to date: the category as it is now, or none if it was
 * deleted.
 */
export async function freshSnapshot(
  ctx: QueryCtx,
  snapshot: CustomCategorySnapshot | undefined,
): Promise<CustomCategorySnapshot | undefined> {
  if (!snapshot) return undefined
  const row = await ctx.db.get('categories', snapshot.id)
  return row ? snapshotOf(row) : undefined
}
