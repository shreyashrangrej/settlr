import { ConvexError, v } from 'convex/values'

import { internal } from './_generated/api'
import type { Doc } from './_generated/dataModel'
import { internalMutation, mutation, query, type QueryCtx } from './_generated/server'
import { record, requireFriend } from './friends'
import { MAX_GROUPS, insertGroupExpense, payerUserId, requireGroup } from './groups'
import { requireUser } from './lib/auth'
import { moveBalances } from './lib/banks'
import { freshSnapshot } from './lib/categories'
import { FREE_RESTORE_DAYS, isPro, proMessage } from './lib/plan'
import { deleteReceipt } from './lib/receipts'

// Deleted expenses wait here for 30 days (see `trash` in schema.ts); a
// free account can restore them for the first 7 (lib/plan.ts). A
// restore puts the expense back through the same code that adds one, so
// balances and totals move back too.

const KEEP_MS = 30 * 24 * 60 * 60 * 1000
// Free accounts can restore for the first week; Pro for all 30 days.
const FREE_RESTORE_MS = FREE_RESTORE_DAYS * 24 * 60 * 60 * 1000

// A trashed group expense can be restored by whoever deleted it and by the
// group's owner, so a member can't quietly make one disappear. Only the
// owner can delete one for good before the 30 days are up.
async function ownsGroupOf(ctx: QueryCtx, userId: string, row: Doc<'trash'>) {
  if (row.item.kind !== 'group') return false
  const group = await ctx.db.get('groups', row.item.groupId)
  return group?.userId === userId
}

async function canRestore(ctx: QueryCtx, userId: string, row: Doc<'trash'>) {
  return row.userId === userId || (await ownsGroupOf(ctx, userId, row))
}

/**
 * Your deleted expenses, plus group expenses others deleted from groups you
 * own, newest first.
 */
export const list = query({
  args: {},
  handler: async (ctx) => {
    const { userId } = await requireUser(ctx)
    const [mine, owned, pro] = await Promise.all([
      ctx.db
        .query('trash')
        .withIndex('by_userId', (q) => q.eq('userId', userId))
        .order('desc')
        .take(200),
      ctx.db
        .query('groups')
        .withIndex('by_userId', (q) => q.eq('userId', userId))
        .take(MAX_GROUPS),
      isPro(ctx, userId),
    ])
    // Check every owned group (even if no other member is currently linked, a
    // former member may have deleted an expense before being unlinked/removed).
    const others = (
      await Promise.all(
        owned.map((group) =>
          ctx.db
            .query('trash')
            .withIndex('by_groupId', (q) => q.eq('groupId', group._id))
            .order('desc')
            .take(50),
        ),
      )
    )
      .flat()
      .filter((row) => row.userId !== userId)
    const rows = [...mine, ...others]
      .sort((a, b) => b._creationTime - a._creationTime)
      .slice(0, 200)
    return rows.map((row) => ({
      id: row._id,
      deletedAt: row._creationTime,
      expiresAt: row._creationTime + KEEP_MS,
      // After this a free account can't restore it (it stays until expiresAt).
      restorableUntil: row._creationTime + (pro ? KEEP_MS : FREE_RESTORE_MS),
      description: row.description,
      amountCents: row.amountCents,
      currency: row.currency,
      kind: row.item.kind,
      where: row.where ?? null,
      date: row.item.expense.date,
      category: row.item.expense.category,
      customCategory: row.item.expense.customCategory ?? null,
      // Someone else deleted it (from a group you own).
      deletedBy: row.userId === userId ? null : (row.deletedByName ?? 'A member'),
    }))
  },
})

/** Puts a deleted expense back where it was. */
export const restore = mutation({
  args: { trashId: v.id('trash') },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx)
    const row = await ctx.db.get('trash', args.trashId)
    if (!row || !(await canRestore(ctx, me.userId, row))) {
      throw new ConvexError('That expense is no longer in your trash.')
    }
    if (
      Date.now() - row._creationTime > FREE_RESTORE_MS &&
      !(await isPro(ctx, me.userId))
    ) {
      throw new ConvexError(
        proMessage(`Restoring expenses deleted more than ${FREE_RESTORE_DAYS} days ago is`),
      )
    }
    const item = row.item
    // The category may have been renamed or deleted since.
    item.expense.customCategory = await freshSnapshot(ctx, item.expense.customCategory)
    // And the card or bank account it was paid with may have been removed,
    // or (in a group) the member who paid may be someone else now.
    if (item.expense.creditCardId || item.expense.bankAccountId) {
      const [card, bank] = await Promise.all([
        item.expense.creditCardId && ctx.db.get('creditCards', item.expense.creditCardId),
        item.expense.bankAccountId && ctx.db.get('bankAccounts', item.expense.bankAccountId),
      ])
      const group = item.kind === 'group' ? await ctx.db.get('groups', item.groupId) : null
      const payer = item.kind === 'group' ? group && payerUserId(group, item.expense.paidBy) : me.userId
      if (!card || card.userId !== payer) item.expense.creditCardId = undefined
      if (!bank || bank.userId !== payer) {
        item.expense.bankAccountId = undefined
        item.expense.bankCents = undefined
      }
    }
    if (item.kind === 'personal') {
      // So may the family member it was for.
      const memberId = item.expense.familyMemberId
      const member = memberId ? await ctx.db.get('familyMembers', memberId) : null
      await ctx.db.insert('personalExpenses', {
        userId: me.userId,
        ...item.expense,
        familyMemberId: member?.userId === me.userId ? member._id : undefined,
      })
      await moveBalances(ctx, null, { ...item.expense, owner: me.userId })
    } else if (item.kind === 'friend') {
      const friend = await requireFriend(ctx, me.userId, item.friendId).catch(() => null)
      if (!friend) throw new ConvexError('That friend has been removed, so it can’t come back.')
      await record(
        ctx,
        me,
        friend,
        { kind: 'expense', userId: me.userId, friendId: friend._id, ...item.expense },
        item.theirBank,
      )
    } else {
      const group = await requireGroup(ctx, me.userId, item.groupId).catch(() => null)
      if (!group) throw new ConvexError('That group is gone, so it can’t come back.')
      const ids = new Set(group.members.map((m) => m.id))
      const people = [item.expense.paidBy, ...item.expense.splitAmong]
      if (!people.every((id) => ids.has(id))) {
        throw new ConvexError('Someone on it has left the group, so it can’t come back.')
      }
      await insertGroupExpense(
        ctx,
        me,
        group,
        { groupId: group._id, ...item.expense },
        { quiet: true, restored: true },
      )
    }
    await ctx.db.delete('trash', row._id)
    return item.kind
  },
})

/** Deletes a trashed expense for good, with its receipt. */
export const purge = mutation({
  args: { trashId: v.id('trash') },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const row = await ctx.db.get('trash', args.trashId)
    if (!row || !(await canRestore(ctx, userId, row))) return null
    if (row.item.kind === 'group' && !(await ownsGroupOf(ctx, userId, row))) {
      const group = await ctx.db.get('groups', row.item.groupId)
      if (group) {
        throw new ConvexError(
          `Only ${group.name}’s owner can delete this for good. It clears itself after 30 days.`,
        )
      }
    }
    if (row.item.expense.receiptId) await deleteReceipt(ctx, row.item.expense.receiptId)
    await ctx.db.delete('trash', row._id)
    return null
  },
})

/** Daily: empties trash older than 30 days. */
export const purgeExpired = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - KEEP_MS
    const rows = await ctx.db
      .query('trash')
      .withIndex('by_creation_time', (q) => q.lt('_creationTime', cutoff))
      .take(200)
    for (const row of rows) {
      if (row.item.expense.receiptId) await deleteReceipt(ctx, row.item.expense.receiptId)
      await ctx.db.delete('trash', row._id)
    }
    if (rows.length === 200) await ctx.scheduler.runAfter(0, internal.trash.purgeExpired, {})
    return null
  },
})
