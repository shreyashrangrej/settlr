import { ConvexError, v } from 'convex/values'

import {
  CATEGORIES,
  CATEGORY_HUES,
  CATEGORY_ICONS,
  CATEGORY_NAME_MAX,
  MAX_CUSTOM_CATEGORIES,
} from '@settlr/shared/schemas'
import { categoryLabel } from '@settlr/shared/format'
import { internal } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { internalMutation, mutation, query, type MutationCtx } from './_generated/server'
import { requireUser } from './lib/auth'
import { requirePro } from './lib/plan'
import { snapshotOf } from './lib/categories'
import * as input from './lib/input'

// Your own categories, on top of the built-in ones. Each expense in one
// keeps a copy of it (name, icon, hue), so lists, exports and the people
// you share expenses with see it without looking it up; renaming or
// deleting one updates those copies in the background (`sync`).

/** The caller's categories, by name. */
export const list = query({
  args: {},
  handler: async (ctx) => {
    const { userId } = await requireUser(ctx)
    const rows = await ctx.db
      .query('categories')
      .withIndex('by_userId', (q) => q.eq('userId', userId))
      .take(MAX_CUSTOM_CATEGORIES)
    return rows
      .map(snapshotOf)
      .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }))
  },
})

const fields = { name: v.string(), icon: v.string(), hue: v.string() }

async function checked(
  ctx: MutationCtx,
  userId: string,
  args: { name: string; icon: string; hue: string },
  self?: Id<'categories'>,
) {
  const name = input.text(args.name, 'Name', CATEGORY_NAME_MAX)
  if (!(CATEGORY_ICONS as ReadonlyArray<string>).includes(args.icon)) {
    throw new ConvexError('Pick an icon from the list.')
  }
  if (!(CATEGORY_HUES as ReadonlyArray<string>).includes(args.hue)) {
    throw new ConvexError('Pick a colour from the list.')
  }
  const same = (other: string) => other.localeCompare(name, 'en', { sensitivity: 'base' }) === 0
  if (CATEGORIES.some((c) => same(categoryLabel(c)))) {
    throw new ConvexError(`${name} is already a built-in category.`)
  }
  const mine = await ctx.db
    .query('categories')
    .withIndex('by_userId', (q) => q.eq('userId', userId))
    .take(MAX_CUSTOM_CATEGORIES + 1)
  if (mine.some((c) => c._id !== self && same(c.name))) {
    throw new ConvexError(`You already have a category called ${name}.`)
  }
  return { name, icon: args.icon, hue: args.hue, count: mine.length }
}

export const create = mutation({
  args: fields,
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    // Renaming and deleting stay free, so a downgrade never strands any.
    await requirePro(ctx, userId, 'Your own categories are')
    const { count, ...row } = await checked(ctx, userId, args)
    if (count >= MAX_CUSTOM_CATEGORIES) {
      throw new ConvexError(`You can have up to ${MAX_CUSTOM_CATEGORIES} categories of your own.`)
    }
    return await ctx.db.insert('categories', { userId, ...row })
  },
})

export const update = mutation({
  args: { categoryId: v.id('categories'), ...fields },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const existing = await ctx.db.get('categories', args.categoryId)
    if (!existing || existing.userId !== userId) {
      throw new ConvexError('That category doesn’t exist.')
    }
    const { count: _, ...row } = await checked(ctx, userId, args, existing._id)
    await ctx.db.patch('categories', existing._id, row)
    await syncCopies(ctx, existing._id)
    return null
  },
})

/**
 * Deletes one of your categories. Its expenses go back to 'other' (the
 * built-in category they kept), and budget limits on it are dropped.
 */
export const remove = mutation({
  args: { categoryId: v.id('categories') },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const existing = await ctx.db.get('categories', args.categoryId)
    if (!existing || existing.userId !== userId) {
      throw new ConvexError('That category doesn’t exist.')
    }
    await ctx.db.delete('categories', existing._id)
    const budgets = await ctx.db
      .query('budgets')
      .withIndex('by_userId_and_currency', (q) => q.eq('userId', userId))
      .take(20)
    for (const budget of budgets) {
      if (budget.byCategory?.[existing._id] === undefined) continue
      const { [existing._id]: _, ...byCategory } = budget.byCategory
      await ctx.db.patch('budgets', budget._id, { byCategory })
    }
    await syncCopies(ctx, existing._id)
    return null
  },
})

// The tables whose rows carry a copy of a category, each with a
// `by_customCategory_id` index. (The trash refreshes its copy on restore.)
const TABLES = ['personalExpenses', 'friendEntries', 'groupExpenses', 'recurring'] as const
const BATCH = 200

/**
 * Updates the copies of a category in the same transaction as the rename or
 * delete, so lists show it straight away (a user rarely has more than a
 * page of expenses in one). A table with more than a page is handed to
 * `sync`, which pages through it and the tables after it in the background.
 */
async function syncCopies(ctx: MutationCtx, categoryId: Id<'categories'>) {
  const row = await ctx.db.get('categories', categoryId)
  const customCategory = row ? snapshotOf(row) : undefined
  for (const [table, name] of TABLES.entries()) {
    // `take`, not `paginate`: a function may only run one paginated query.
    const docs = await ctx.db
      .query(name)
      .withIndex('by_customCategory_id', (q) => q.eq('customCategory.id', categoryId))
      .take(BATCH + 1)
    if (docs.length > BATCH) {
      // Patching a row twice is harmless, so `sync` can start this table over.
      await ctx.scheduler.runAfter(0, internal.categories.sync, { categoryId, table, cursor: null })
      return
    }
    for (const doc of docs) await ctx.db.patch(name, doc._id, { customCategory })
  }
}

/**
 * Brings every copy of a category up to date, a page at a time: the
 * category as it is now, or, once it's deleted, none (the rows already
 * have the built-in 'other').
 */
export const sync = internalMutation({
  args: { categoryId: v.id('categories'), table: v.number(), cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, args) => {
    const name = TABLES[args.table]
    if (!name) return null
    const row = await ctx.db.get('categories', args.categoryId)
    const customCategory = row ? snapshotOf(row) : undefined
    const page = await ctx.db
      .query(name)
      .withIndex('by_customCategory_id', (q) => q.eq('customCategory.id', args.categoryId))
      .paginate({ numItems: BATCH, cursor: args.cursor })
    for (const doc of page.page) {
      await ctx.db.patch(name, doc._id, { customCategory })
    }
    await ctx.scheduler.runAfter(0, internal.categories.sync, {
      categoryId: args.categoryId,
      ...(page.isDone
        ? { table: args.table + 1, cursor: null }
        : { table: args.table, cursor: page.continueCursor }),
    })
    return null
  },
})
