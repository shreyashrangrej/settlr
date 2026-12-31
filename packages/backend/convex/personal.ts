import { ConvexError, v } from 'convex/values'

import { shiftMonth } from '@settlr/shared/format'
import { categoryKey } from '@settlr/shared/schemas'
import type { Doc, Id } from './_generated/dataModel'
import { mutation, query, type QueryCtx } from './_generated/server'
import { requireUser } from './lib/auth'
import * as input from './lib/input'
import { categoryFields, customCategoryArg } from './lib/categories'
import { habitTarget, rememberHabit } from './lib/habits'
import { familyField, familyMemberArg, memberMap, type MemberTag } from './lib/family'

export { memberMap }
import { attachReceipt } from './lib/receipts'
import { bankAccountArg, moveBalances } from './lib/banks'
import { creditCardArg, paidWith } from './lib/creditCards'
import { category, currency, paymentMethodArg } from './lib/validators'

// Enough for any realistic month; the page says so if a month has more.
const MAX_PER_MONTH = 1000

/**
 * One expense as `month` and `expense` (and family.ts) return it.
 * `members` looks up who it was for; a member deleted since is left out.
 */
export function expenseView(e: Doc<'personalExpenses'>, members: Map<string, MemberTag>) {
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
    familyMember: (e.familyMemberId && members.get(e.familyMemberId)) || null,
    paymentMethod: e.paymentMethod ?? null,
    creditCardId: e.creditCardId ?? null,
    bankAccountId: e.bankAccountId ?? null,
  }
}


type Row = Pick<Doc<'personalExpenses'>, 'category' | 'currency'> & {
  key: string
  customCategory: Doc<'personalExpenses'>['customCategory'] | null
  cents: number
}

/** Totals per currency and per category (and currency), biggest first. */
export function summarize(items: Array<Doc<'personalExpenses'>>) {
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
    totals: [...totals]
      .map(([currency, cents]) => ({ currency, cents }))
      .sort((a, b) => b.cents - a.cents),
    byCategory: [...byCategory.values()].sort((a, b) => b.cents - a.cents),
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
    return expense && expense.userId === userId
      ? expenseView(expense, await memberMap(ctx, userId))
      : null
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
    const members = await memberMap(ctx, userId)
    return {
      month,
      items: items.map((e) => expenseView(e, members)),
      truncated: rows.length > MAX_PER_MONTH,
      ...summarize(items),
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
  // Who it was for (Pro): a family member, null for you; left out keeps it.
  familyMemberId: familyMemberArg,
  // Cash, UPI or card; null for none; left out keeps it.
  paymentMethod: paymentMethodArg,
  // One of your credit cards (makes it 'card'); null for none; left out keeps it.
  creditCardId: creditCardArg,
  // One of your bank accounts (makes it 'upi', and comes off its balance);
  // null for none; left out keeps it.
  bankAccountId: bankAccountArg,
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
    const description = input.text(args.description, 'Description', 80)
    const categories = await categoryFields(ctx, userId, args)
    const paid = await paidWith(ctx, userId, args, args, { payer: true })
    const expenseId = await ctx.db.insert('personalExpenses', {
      userId,
      description,
      amountCents: input.amount(args.amountCents),
      currency: args.currency,
      ...categories,
      date: input.isoDate(args.date),
      receiptId: await attachReceipt(ctx, userId, args.receiptId),
      tags: input.tags(args.tags),
      familyMemberId: await familyField(ctx, userId, args.familyMemberId),
      ...paid,
    })
    await moveBalances(ctx, null, { ...paid, owner: userId })
    await rememberHabit(ctx, userId, habitTarget.personal, {
      description,
      category: categories.category,
      customCategoryId: categories.customCategory?.id,
    })
    return expenseId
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
    const paid = await paidWith(ctx, userId, args, args, { payer: true, existing: expense })
    await ctx.db.patch('personalExpenses', expense._id, {
      description: input.text(args.description, 'Description', 80),
      amountCents: input.amount(args.amountCents),
      currency: args.currency,
      ...(await categoryFields(ctx, userId, args, expense)),
      date: input.isoDate(args.date),
      receiptId: await attachReceipt(ctx, userId, args.receiptId, expense.receiptId),
      tags: input.editedTags(args.tags, expense.tags),
      familyMemberId: await familyField(ctx, userId, args.familyMemberId, expense.familyMemberId),
      ...paid,
    })
    await moveBalances(ctx, { ...expense, owner: userId }, { ...paid, owner: userId })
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
    await moveBalances(ctx, { ...expense, owner: userId }, null)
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
          familyMemberId: expense.familyMemberId,
          paymentMethod: expense.paymentMethod,
          creditCardId: expense.creditCardId,
          bankAccountId: expense.bankAccountId,
          bankCents: expense.bankCents,
        },
      },
    })
  },
})
