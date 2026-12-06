import { ConvexError, v } from 'convex/values'

import { MAX_ITEMS, itemisedSplit } from '@settlr/shared/split'
import { mutation, query, type QueryCtx } from './_generated/server'
import { requireUser } from './lib/auth'
import * as input from './lib/input'
import { newToken } from './lib/tokens'
import { category } from './lib/validators'
import {
  checkExpense,
  findGroup,
  insertGroupExpense,
  requireGroup,
  viewerMemberId,
} from './groups'
import { DAY, withinLimit } from './usage'

// Bills the table claims together: someone in a group enters (or scans) a
// bill's items and shares a link; everyone opens it on their own phone and
// taps what they had, signed in or not. Claims show up for everyone as
// they're made. Once every item is claimed, a member saves it as a group
// expense split by item (tax and tip spread by what each person had).

export const MAX_OPEN_BILLS = 20
// Taps on one bill in a day, so a leaked link can't be hammered.
const CLAIMS_PER_DAY = 1000

async function billByToken(ctx: QueryCtx, token: string) {
  if (!/^[0-9a-f]{32}$/.test(token)) return null
  return await ctx.db
    .query('bills')
    .withIndex('by_token', (q) => q.eq('token', token))
    .unique()
}

/** Starts a bill for the table to claim. Returns its link's token. */
export const create = mutation({
  args: {
    groupId: v.id('groups'),
    description: v.string(),
    paidBy: v.string(),
    category,
    date: v.string(),
    items: v.array(v.object({ name: v.string(), amountCents: v.number() })),
    // Tax, tip or service; negative for a discount.
    extraCents: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx)
    const group = await requireGroup(ctx, me.userId, args.groupId)
    if (!group.members.some((m) => m.id === args.paidBy)) {
      throw new ConvexError('The payer is not a member of this group.')
    }
    if (args.items.length === 0) throw new ConvexError('Add at least one item.')
    if (args.items.length > MAX_ITEMS) {
      throw new ConvexError(`A bill can have up to ${MAX_ITEMS} items.`)
    }
    const items = args.items.map((item) => ({
      name: input.text(item.name, 'Item name', 60),
      amountCents: input.amount(item.amountCents),
      memberIds: [],
    }))
    const itemsTotal = items.reduce((acc, item) => acc + item.amountCents, 0)
    const extraCents = args.extraCents ?? 0
    if (!Number.isInteger(extraCents) || Math.abs(extraCents) > itemsTotal) {
      throw new ConvexError('Tax and tip can’t be more than the items come to.')
    }
    input.amount(itemsTotal + extraCents)
    const open = await ctx.db
      .query('bills')
      .withIndex('by_groupId_and_expenseId', (q) =>
        q.eq('groupId', group._id).eq('expenseId', undefined),
      )
      .take(MAX_OPEN_BILLS)
    if (open.length >= MAX_OPEN_BILLS) {
      throw new ConvexError(
        `A group can have ${MAX_OPEN_BILLS} bills being claimed at once. Save or delete one first.`,
      )
    }
    const token = newToken()
    const billId = await ctx.db.insert('bills', {
      token,
      groupId: group._id,
      createdBy: me.userId,
      description: input.text(args.description || 'Bill', 'Description', 80),
      paidBy: args.paidBy,
      category: args.category,
      date: input.isoDate(args.date),
      items,
      extraCents,
    })
    return { billId, token }
  },
})

/**
 * A bill behind its link, for anyone who has it: the items with who has
 * claimed each, what that comes to per person so far, and whether the
 * viewer (if they're signed in and in the group) can save it.
 */
export const get = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const bill = await billByToken(ctx, args.token)
    const group = bill ? await ctx.db.get('groups', bill.groupId) : null
    if (!bill || !group) return null
    const identity = await ctx.auth.getUserIdentity()
    const viewer = identity ? viewerMemberId(group, identity.tokenIdentifier) : null
    const order = group.members.map((m) => m.id)
    const itemsTotal = bill.items.reduce((acc, item) => acc + item.amountCents, 0)
    const claimed = bill.items.filter((item) => item.memberIds.length > 0)
    const claimedTotal = claimed.reduce((acc, item) => acc + item.amountCents, 0)
    // So far: the claimed items, with their part of the tax and tip.
    const owed = itemisedSplit(
      claimed,
      itemsTotal > 0 ? Math.round((bill.extraCents * claimedTotal) / itemsTotal) : 0,
      order,
    )
    return {
      id: bill._id,
      description: bill.description,
      date: bill.date,
      category: bill.category,
      groupName: group.name,
      currency: group.currency,
      paidBy: bill.paidBy,
      members: group.members.map((m) => ({ id: m.id, name: m.name })),
      items: bill.items,
      extraCents: bill.extraCents,
      totalCents: itemsTotal + bill.extraCents,
      unclaimed: bill.items.length - claimed.length,
      owed: Object.fromEntries(owed),
      saved: bill.expenseId !== undefined,
      // The viewer's member, if they're signed in and in the group: they
      // can open it there and save it.
      viewerMemberId: viewer,
      groupId: viewer ? group._id : null,
    }
  },
})

/** Claims (or unclaims) an item of a bill for one member. Anyone with the link can. */
export const claim = mutation({
  args: {
    token: v.string(),
    itemIndex: v.number(),
    memberId: v.string(),
    claimed: v.boolean(),
  },
  handler: async (ctx, args) => {
    const bill = await billByToken(ctx, args.token)
    const group = bill ? await ctx.db.get('groups', bill.groupId) : null
    if (!bill || !group) throw new ConvexError('This bill’s link no longer works.')
    if (bill.expenseId) throw new ConvexError('This bill has been saved already.')
    const order = group.members.map((m) => m.id)
    if (!order.includes(args.memberId)) throw new ConvexError('Pick someone from the group.')
    const item = bill.items[args.itemIndex]
    if (!Number.isInteger(args.itemIndex) || !item) throw new ConvexError('That item is gone.')
    if (!(await withinLimit(ctx, `bill-claim:${bill._id}`, CLAIMS_PER_DAY, DAY))) {
      throw new ConvexError('Too many changes to this bill today.')
    }
    const memberIds = args.claimed
      ? order.filter((id) => id === args.memberId || item.memberIds.includes(id))
      : item.memberIds.filter((id) => id !== args.memberId)
    await ctx.db.patch('bills', bill._id, {
      items: bill.items.map((it, i) => (i === args.itemIndex ? { ...it, memberIds } : it)),
    })
    return null
  },
})

/** Saves a fully claimed bill as a group expense split by item. Members only. */
export const save = mutation({
  args: { billId: v.id('bills') },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx)
    const bill = await ctx.db.get('bills', args.billId)
    if (!bill) throw new ConvexError('That bill doesn’t exist.')
    const group = await requireGroup(ctx, me.userId, bill.groupId)
    if (bill.expenseId) throw new ConvexError('This bill has been saved already.')
    const open = bill.items.find((item) => item.memberIds.length === 0)
    if (open) throw new ConvexError(`Nobody has claimed “${open.name}” yet.`)
    const itemsTotal = bill.items.reduce((acc, item) => acc + item.amountCents, 0)
    const expense = checkExpense(group, {
      description: bill.description,
      amountCents: itemsTotal + bill.extraCents,
      paidBy: bill.paidBy,
      splitAmong: [],
      category: bill.category,
      date: bill.date,
      split: {
        mode: 'items',
        items: bill.items,
        extraCents: bill.extraCents || undefined,
      },
    })
    const expenseId = await insertGroupExpense(ctx, me, group, expense)
    await ctx.db.patch('bills', bill._id, { expenseId })
    return expenseId
  },
})

/** Deletes a bill that's being claimed (or a saved one's link). Members only. */
export const remove = mutation({
  args: { billId: v.id('bills') },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx)
    const bill = await ctx.db.get('bills', args.billId)
    if (!bill) return null
    await requireGroup(ctx, me.userId, bill.groupId)
    await ctx.db.delete('bills', bill._id)
    return null
  },
})

/** A group's bills still being claimed, newest first. */
export const open = query({
  args: { groupId: v.string() },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const group = await findGroup(ctx, userId, args.groupId)
    if (!group) return []
    const bills = await ctx.db
      .query('bills')
      .withIndex('by_groupId_and_expenseId', (q) =>
        q.eq('groupId', group._id).eq('expenseId', undefined),
      )
      .order('desc')
      .take(MAX_OPEN_BILLS)
    return bills.map((bill) => ({
      id: bill._id,
      token: bill.token,
      description: bill.description,
      totalCents: bill.items.reduce((acc, item) => acc + item.amountCents, 0) + bill.extraCents,
      itemCount: bill.items.length,
      claimedCount: bill.items.filter((item) => item.memberIds.length > 0).length,
    }))
  },
})
