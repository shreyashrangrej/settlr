import { ConvexError, v } from 'convex/values'

import { shiftMonth } from '@settlr/shared/format'
import { categoryKey } from '@settlr/shared/schemas'
import type { Doc, Id } from './_generated/dataModel'
import { mutation, query, type QueryCtx } from './_generated/server'
import { requireUser } from './lib/auth'
import * as input from './lib/input'
import { categoryFields, customCategoryArg } from './lib/categories'
import { attachReceipt } from './lib/receipts'
import { category, currency } from './lib/validators'

// Enough for any realistic month; the page says so if a month has more.
const MAX_PER_MONTH = 1000

/** One month of the caller's own spending, newest first, with totals. */
// One expense as `month` and `expense` return it.
function expenseView(e: Doc<'personalExpenses'>) {
  return {
    id: e._id,
    description: e.description,
    amountCents: e.amountCents,
    currency: e.currency,
    category: e.category,
    customCategory: e.customCategory ?? null,
    date: e.date,
    receiptId: e.receiptId ?? null,
    tags: e.tags ?? [],
    recurring: e.recurringId !== undefined,
  }
}

/**
 * One of your personal expenses, shaped like a `month` item, or null if
 * it's missing or not yours.
 */
export const expense = query({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const id = ctx.db.normalizeId('personalExpenses', args.id)
    const expense = id ? await ctx.db.get('personalExpenses', id) : null
    return expense && expense.userId === userId ? expenseView(expense) : null
  },
})

export const month = query({
  args: { month: v.string() },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const month = input.isoMonth(args.month)
    const rows = await ctx.db
      .query('personalExpenses')
      .withIndex('by_userId_and_date', (q) =>
        q
          .eq('userId', userId)
          .gte('date', `${month}-01`)
          .lt('date', `${shiftMonth(month, 1)}-01`),
      )
      .order('desc')
      .take(MAX_PER_MONTH + 1)
    const items = rows.slice(0, MAX_PER_MONTH)

    type Row = Pick<Doc<'personalExpenses'>, 'category' | 'currency'> & {
      key: string
      customCategory: Doc<'personalExpenses'>['customCategory'] | null
      cents: number
    }
    const totals = new Map<Doc<'personalExpenses'>['currency'], number>()
    const byCategory = new Map<string, Row>()
    for (const e of items) {
      totals.set(e.currency, (totals.get(e.currency) ?? 0) + e.amountCents)
      const category = categoryKey(e)
      const key = `${e.currency}:${category}`
      const row: Row = byCategory.get(key) ?? {
        key: category,
        category: e.category,
        customCategory: e.customCategory ?? null,
        currency: e.currency,
        cents: 0,
      }
      row.cents += e.amountCents
      byCategory.set(key, row)
    }

    return {
      month,
      items: items.map(expenseView),
      truncated: rows.length > MAX_PER_MONTH,
      totals: [...totals]
        .map(([currency, cents]) => ({ currency, cents }))
        .sort((a, b) => b.cents - a.cents),
      byCategory: [...byCategory.values()].sort((a, b) => b.cents - a.cents),
    }
  },
})

const fields = {
  description: v.string(),
  amountCents: v.number(),
  currency,
  category,
  // One of your own categories (null for none); left out, the expense
  // keeps the one it has (see lib/categories.ts).
  customCategoryId: customCategoryArg,
  date: v.string(),
  tags: v.optional(v.array(v.string())),
}

async function requireExpense(ctx: QueryCtx, userId: string, expenseId: Id<'personalExpenses'>) {
  const expense = await ctx.db.get('personalExpenses', expenseId)
  if (!expense || expense.userId !== userId) {
    throw new ConvexError('That expense doesn’t exist.')
  }
  return expense
}

export const add = mutation({
  args: { ...fields, receiptId: v.optional(v.id('receipts')) },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    return await ctx.db.insert('personalExpenses', {
      userId,
      description: input.text(args.description, 'Description', 80),
      amountCents: input.amount(args.amountCents),
      currency: args.currency,
      ...(await categoryFields(ctx, userId, args)),
      date: input.isoDate(args.date),
      receiptId: await attachReceipt(ctx, userId, args.receiptId),
      tags: input.tags(args.tags),
    })
  },
})

/** Edits an expense. `receiptId` is the receipt it should end up with. */
export const update = mutation({
  args: {
    expenseId: v.id('personalExpenses'),
    ...fields,
    receiptId: v.union(v.id('receipts'), v.null()),
  },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const expense = await requireExpense(ctx, userId, args.expenseId)
    await ctx.db.patch('personalExpenses', expense._id, {
      description: input.text(args.description, 'Description', 80),
      amountCents: input.amount(args.amountCents),
      currency: args.currency,
      ...(await categoryFields(ctx, userId, args, expense)),
      date: input.isoDate(args.date),
      receiptId: await attachReceipt(ctx, userId, args.receiptId, expense.receiptId),
      tags: input.tags(args.tags),
    })
    return null
  },
})

/** Deletes an expense into the trash; returns the trash row for Undo. */
export const remove = mutation({
  args: { expenseId: v.id('personalExpenses') },
  handler: async (ctx, args): Promise<Id<'trash'>> => {
    const { userId } = await requireUser(ctx)
    const expense = await requireExpense(ctx, userId, args.expenseId)
    await ctx.db.delete('personalExpenses', expense._id)
    return await ctx.db.insert('trash', {
      userId,
      description: expense.description,
      amountCents: expense.amountCents,
      currency: expense.currency,
      item: {
        kind: 'personal',
        expense: {
          description: expense.description,
          amountCents: expense.amountCents,
          currency: expense.currency,
          category: expense.category,
          customCategory: expense.customCategory,
          date: expense.date,
          receiptId: expense.receiptId,
          tags: expense.tags,
          recurringId: expense.recurringId,
        },
      },
    })
  },
})
