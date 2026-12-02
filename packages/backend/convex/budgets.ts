import { ConvexError, v } from 'convex/values'

import { isCategory } from '@settlr/shared/schemas'
import { mutation, query } from './_generated/server'
import { monthItems, spendingOf } from './expenses'
import { requireUser } from './lib/auth'
import { isPro, proMessage, requirePro } from './lib/plan'
import * as input from './lib/input'
import { category, currency } from './lib/validators'

// Monthly budgets for what you spend: your personal expenses plus your share
// of expenses with friends and in groups. There are only a handful of
// currencies, so a user has at most one budget each.


/**
 * What you spent in a month, per currency: personal expenses, your share of
 * one-on-one expenses with friends, and your share of group expenses (the
 * same items as the Expenses page). Settle-up payments aren't spending.
 */
export const monthSpending = query({
  args: { month: v.string() },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const { items } = await monthItems(ctx, userId, input.isoMonth(args.month))
    return spendingOf(items)
  },
})

/** The caller's monthly budgets, one per currency. */
export const list = query({
  args: {},
  handler: async (ctx) => {
    const { userId } = await requireUser(ctx)
    const rows = await ctx.db
      .query('budgets')
      .withIndex('by_userId_and_currency', (q) => q.eq('userId', userId))
      .take(20)
    return rows.map((row) => ({
      currency: row.currency,
      amountCents: row.amountCents,
      byCategory: row.byCategory ?? {},
    }))
  },
})

/** Sets (or replaces) the monthly budget for a currency. */
export const set = mutation({
  args: { currency, amountCents: v.number() },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const amountCents = input.amount(args.amountCents)
    const existing = await ctx.db
      .query('budgets')
      .withIndex('by_userId_and_currency', (q) =>
        q.eq('userId', userId).eq('currency', args.currency),
      )
      .unique()
    if (!existing && !(await isPro(ctx, userId))) {
      // Free accounts get one monthly budget; budgets in more currencies are Pro.
      const other = await ctx.db
        .query('budgets')
        .withIndex('by_userId_and_currency', (q) => q.eq('userId', userId))
        .first()
      if (other) throw new ConvexError(proMessage('Budgets in more than one currency are'))
    }
    if (existing) {
      await ctx.db.patch('budgets', existing._id, { amountCents })
    } else {
      await ctx.db.insert('budgets', { userId, currency: args.currency, amountCents })
    }
    return null
  },
})

export const remove = mutation({
  args: { currency },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const existing = await ctx.db
      .query('budgets')
      .withIndex('by_userId_and_currency', (q) =>
        q.eq('userId', userId).eq('currency', args.currency),
      )
      .unique()
    if (existing) await ctx.db.delete('budgets', existing._id)
    return null
  },
})

/**
 * Sets (or with null, clears) a limit for one category inside a currency's
 * budget. The monthly budget must exist first.
 */
export const setCategory = mutation({
  args: {
    currency,
    // A built-in category or one of your own.
    category: v.union(category, v.id('categories')),
    amountCents: v.union(v.number(), v.null()),
  },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    // Clearing a limit stays free.
    if (args.amountCents !== null) await requirePro(ctx, userId, 'Category budgets are')
    if (!isCategory(args.category) && args.amountCents !== null) {
      const own = await ctx.db.get('categories', args.category)
      if (!own || own.userId !== userId) throw new ConvexError('That category doesn’t exist.')
    }
    const existing = await ctx.db
      .query('budgets')
      .withIndex('by_userId_and_currency', (q) =>
        q.eq('userId', userId).eq('currency', args.currency),
      )
      .unique()
    if (!existing) throw new ConvexError(`Set a monthly ${args.currency} budget first.`)
    const byCategory = { ...(existing.byCategory ?? {}) }
    if (args.amountCents === null) delete byCategory[args.category]
    else byCategory[args.category] = input.amount(args.amountCents)
    await ctx.db.patch('budgets', existing._id, { byCategory })
    return null
  },
})
