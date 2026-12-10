import { ConvexError, v } from 'convex/values'

import type { Doc } from './_generated/dataModel'
import { mutation, query, type MutationCtx, type QueryCtx } from './_generated/server'
import { requireUser } from './lib/auth'
import { logActivity } from './lib/activity'
import { linkedCounterpart, mirrorEntry, type NewEntry } from './lib/friendship'
import {
  addToBalance,
  applyGroupPayment,
  friendDelta,
  memberNet,
  myFriendShare,
  settleUp,
  shares,
} from './lib/ledger'
import { notify } from './lib/notify'
import { profileOf } from './lib/profile'
import { newToken } from './lib/tokens'
import { currency } from './lib/validators'
import { requireFriend } from './friends'
import { MAX_MEMBERS, memberUserId, requireGroup, viewerMemberId } from './groups'
import { DAY, withinLimit } from './usage'

// Pay links: a page per person who owes you, for sending over WhatsApp or
// anywhere else. It shows what they owe and the expenses behind it, a UPI
// button when you have a UPI id, and "I've paid", which records a payment
// for you to confirm (the same as when a friend records one). No sign-in:
// the token is the key, and the amount is worked out when it's opened.

// New links a person can make in a day, and "I've paid" taps per link.
export const PAY_LINKS_PER_DAY = 100
export const PAY_CLAIMS_PER_DAY = 5
// How many expenses the page lists.
const MAX_LINES = 30

async function linkByToken(ctx: QueryCtx, token: string) {
  if (!/^[0-9a-f]{32}$/.test(token)) return null
  return await ctx.db
    .query('payLinks')
    .withIndex('by_token', (q) => q.eq('token', token))
    .unique()
}

async function newLink(ctx: MutationCtx, userId: string) {
  if (!(await withinLimit(ctx, `pay-link-new:${userId}`, PAY_LINKS_PER_DAY, DAY))) {
    throw new ConvexError(`You can make up to ${PAY_LINKS_PER_DAY} pay links a day.`)
  }
  return newToken()
}

/** The pay link for a member of a group who owes you (made once, then reused). */
export const forGroupMember = mutation({
  args: { groupId: v.id('groups'), memberId: v.string() },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx)
    const group = await requireGroup(ctx, me.userId, args.groupId)
    const mine = viewerMemberId(group, me.userId)
    const member = group.members.find((m) => m.id === args.memberId)
    if (!member || member.id === mine) throw new ConvexError('Pick someone else in the group.')
    const links = await ctx.db
      .query('payLinks')
      .withIndex('by_groupId_and_memberId', (q) =>
        q.eq('groupId', group._id).eq('memberId', member.id),
      )
      .take(MAX_MEMBERS)
    const own = links.find((l) => l.userId === me.userId)
    if (own) return own.token
    const token = await newLink(ctx, me.userId)
    await ctx.db.insert('payLinks', {
      token,
      userId: me.userId,
      name: me.name,
      groupId: group._id,
      memberId: member.id,
    })
    return token
  },
})

/** The pay link for a friend's balance in one currency (made once, then reused). */
export const forFriend = mutation({
  args: { friendId: v.id('friends'), currency },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx)
    const friend = await requireFriend(ctx, me.userId, args.friendId)
    const existing = await ctx.db
      .query('payLinks')
      .withIndex('by_friendId_and_currency', (q) =>
        q.eq('friendId', friend._id).eq('currency', args.currency),
      )
      .first()
    if (existing) return existing.token
    const token = await newLink(ctx, me.userId)
    await ctx.db.insert('payLinks', {
      token,
      userId: me.userId,
      name: me.name,
      friendId: friend._id,
      currency: args.currency,
    })
    return token
  },
})

type Line = {
  description: string
  date: string
  amountCents: number
  // What it came to for the person paying.
  shareCents: number
  // Who paid it: them, or the person they owe.
  paidByThem: boolean
}

/**
 * What a pay link shows: who owes whom, how much right now, the expenses
 * behind it and how to pay. Null once the link no longer works (the group
 * or friend is gone, or the person owed has left the group).
 */
export const get = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const link = await linkByToken(ctx, args.token)
    if (!link) return null
    const target = link.groupId ? await groupTarget(ctx, link) : await friendTarget(ctx, link)
    if (!target) return null
    const [upiId, pending] = await Promise.all([
      target.currency === 'INR'
        ? profileOf(ctx, link.userId).then((p) => p?.upiId ?? null)
        : Promise.resolve(null),
      link.groupPaymentId
        ? ctx.db.get('groupPayments', link.groupPaymentId).then((p) => Boolean(p?.unconfirmed))
        : link.friendEntryId
          ? ctx.db
              .get('friendEntries', link.friendEntryId)
              .then((e) => Boolean(e?.kind === 'payment' && e.unconfirmed))
          : Promise.resolve(false),
    ])
    return {
      payeeName: target.payeeName,
      payerName: target.payerName,
      // The group's name, or null for a one-on-one balance.
      where: target.where,
      currency: target.currency,
      amountCents: target.amountCents,
      upiId,
      // An "I've paid" from this link is waiting for them to confirm it.
      pending,
      lines: target.lines,
    }
  },
})

async function groupTarget(ctx: QueryCtx, link: Doc<'payLinks'>, includeLines = true) {
  const group = link.groupId ? await ctx.db.get('groups', link.groupId) : null
  if (!group) return null
  const payeeId = viewerMemberId(group, link.userId)
  const payee = group.members.find((m) => m.id === payeeId)
  const payer = group.members.find((m) => m.id === link.memberId)
  if (!payee || !payer) return null
  const plan = settleUp(group.members).find((s) => s.from === payer.id && s.to === payee.id)
  const lines: Array<Line> = []
  if (includeLines) {
    const order = group.members.map((m) => m.id)
    const recent = await ctx.db
      .query('groupExpenses')
      .withIndex('by_groupId_and_date', (q) => q.eq('groupId', group._id))
      .order('desc')
      .take(200)
    for (const e of recent) {
      const share = shares(e, order).get(payer.id) ?? 0
      if (share === 0 && e.paidBy !== payer.id) continue
      lines.push({
        description: e.description,
        date: e.date,
        amountCents: e.amountCents,
        shareCents: share,
        paidByThem: e.paidBy === payer.id,
      })
      if (lines.length >= MAX_LINES) break
    }
  }
  return {
    group,
    payee,
    payer,
    payeeName: payee.name,
    payerName: payer.name,
    where: group.name,
    currency: group.currency,
    amountCents: plan?.amountCents ?? 0,
    balanceCents: memberNet(payer),
    lines,
  }
}

async function friendTarget(ctx: QueryCtx, link: Doc<'payLinks'>, includeLines = true) {
  const friend = link.friendId ? await ctx.db.get('friends', link.friendId) : null
  if (!friend || friend.userId !== link.userId || !link.currency) return null
  const code = link.currency
  const lines: Array<Line> = []
  if (includeLines) {
    const recent = await ctx.db
      .query('friendEntries')
      .withIndex('by_friendId_and_date', (q) => q.eq('friendId', friend._id))
      .order('desc')
      .take(200)
    for (const e of recent) {
      if (e.kind !== 'expense' || e.currency !== code) continue
      lines.push({
        description: e.description,
        date: e.date,
        amountCents: e.amountCents,
        // The ledger is the owed person's: their friend's share is the rest.
        shareCents: e.amountCents - myFriendShare(e),
        paidByThem: e.paidBy === 'friend',
      })
      if (lines.length >= MAX_LINES) break
    }
  }
  return {
    friend,
    payeeName: link.name,
    payerName: friend.name,
    where: null,
    currency: code,
    amountCents: Math.max(0, friend.balances[code] ?? 0),
    lines,
  }
}

/**
 * "I've paid", from the link: records a payment of what's owed now, which
 * the person owed confirms (or rejects, which takes it back) like any
 * payment someone else records. One at a time per link.
 */
export const markPaid = mutation({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const link = await linkByToken(ctx, args.token)
    const gone = new ConvexError('This link no longer works. Ask for a new one.')
    if (!link) throw gone
    const date = new Date().toISOString().slice(0, 10)

    if (link.groupId) {
      const target = await groupTarget(ctx, link, false)
      if (!target) throw gone
      const { group, payee, payer } = target
      if (link.groupPaymentId) {
        const earlier = await ctx.db.get('groupPayments', link.groupPaymentId)
        if (earlier?.unconfirmed) {
          throw new ConvexError(`${payee.name} has been told already. They’ll confirm it.`)
        }
      }
      if (target.amountCents <= 0) throw new ConvexError('There’s nothing to pay right now.')
      await claimLimit(ctx, link)
      const payment = {
        groupId: group._id,
        from: payer.id,
        to: payee.id,
        amountCents: target.amountCents,
        date,
        // Recorded by the payer (if they're on Settlr), so only the person
        // paid can confirm it.
        recordedBy: memberUserId(group, payer),
        unconfirmed: true,
      }
      const paymentId = await ctx.db.insert('groupPayments', payment)
      await ctx.db.patch('groups', group._id, applyGroupPayment(group, payment, 1))
      await logActivity(ctx, {
        groupId: group._id,
        actorName: payer.name,
        kind: 'payment_added',
        description: `${payer.name} paid ${payee.name} (from a pay link)`,
        amountCents: payment.amountCents,
      })
      await notify(ctx, {
        userId: link.userId,
        kind: 'group_payment',
        actorName: payer.name,
        description: `${payer.name} says they paid you (confirm it in the group)`,
        amountCents: payment.amountCents,
        currency: group.currency,
        groupId: group._id,
        groupName: group.name,
      })
      await ctx.db.patch('payLinks', link._id, { groupPaymentId: paymentId })
      return null
    }

    const target = await friendTarget(ctx, link, false)
    if (!target) throw gone
    const { friend } = target
    if (link.friendEntryId) {
      const earlier = await ctx.db.get('friendEntries', link.friendEntryId)
      if (earlier?.kind === 'payment' && earlier.unconfirmed) {
        throw new ConvexError(`${link.name} has been told already. They’ll confirm it.`)
      }
    }
    if (target.amountCents <= 0) throw new ConvexError('There’s nothing to pay right now.')
    await claimLimit(ctx, link)
    const counterpart = await linkedCounterpart(ctx, friend)
    const entry: NewEntry = {
      kind: 'payment',
      userId: friend.userId,
      friendId: friend._id,
      amountCents: target.amountCents,
      currency: target.currency,
      paidBy: 'friend',
      note: 'From your pay link',
      date,
      unconfirmed: true,
      // The payer, if they're on Settlr, so only the person paid confirms it.
      recordedBy: counterpart?.userId,
    }
    const entryId = await ctx.db.insert('friendEntries', entry)
    const now = Date.now()
    await ctx.db.patch('friends', friend._id, {
      balances: addToBalance(friend.balances, entry.currency, friendDelta(entry)),
      lastActivityAt: now,
    })
    if (counterpart) {
      const { twin } = await mirrorEntry(ctx, entryId, entry, counterpart)
      await ctx.db.patch('friends', counterpart._id, {
        balances: addToBalance(counterpart.balances, twin.currency, friendDelta(twin)),
        lastActivityAt: now,
      })
    }
    await notify(ctx, {
      userId: friend.userId,
      kind: 'friend_payment',
      actorName: friend.name,
      description: 'From your pay link · Confirm you got it',
      amountCents: friendDelta(entry),
      currency: entry.currency,
      friendId: friend._id,
    })
    await ctx.db.patch('payLinks', link._id, { friendEntryId: entryId })
    return null
  },
})

async function claimLimit(ctx: MutationCtx, link: Doc<'payLinks'>) {
  if (!(await withinLimit(ctx, `pay-claim:${link._id}`, PAY_CLAIMS_PER_DAY, DAY))) {
    throw new ConvexError('Too many tries from this link today. Try again tomorrow.')
  }
}
