import { ConvexError, v } from 'convex/values'

import { internal } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import {
  internalMutation,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from './_generated/server'
import { requireUser } from './lib/auth'
import { requirePro } from './lib/plan'
import * as input from './lib/input'
import {
  applyGroupExpense,
  applyGroupPayment,
  memberNet,
  settleUp,
  shares,
} from './lib/ledger'
import { logActivity } from './lib/activity'
import { resolveSplit } from './lib/groupSplit'
import { REMIND_EVERY_MS, notify } from './lib/notify'
import { upiIds } from './lib/profile'
import { attachReceipt, deleteReceipt } from './lib/receipts'
import { groupSettled, isSettled, sortLikeIndex, type SettledCut } from './lib/settled'
import { newToken } from './lib/tokens'
import { categoryFields, customCategoryArg } from './lib/categories'
import { habitTarget, rememberHabit } from './lib/habits'
import { categoryFilterArg, splitCategoryFilter } from './lib/categoryFilter'
import { category, currency, groupSplitInput, original, paymentMethodArg } from './lib/validators'
import { bankAccountArg, moveBalances, ownBanks, paidFrom, type FromBank } from './lib/banks'
import { creditCardArg, ownCards, paidWith } from './lib/creditCards'
import { emailKey, looksLikeEmail, sameEmail } from './lib/emailKey'
import { emailInvite } from './lib/inviteEmail'
import { COMMENTS_PER_HOUR, DAY, GROUP_INVITES_PER_DAY, HOUR, withinLimit } from './usage'
import { daysBetween } from '@settlr/shared/trip'

export const MAX_GROUPS = 200
export const MAX_MEMBERS = 20

type Member = Doc<'groups'>['members'][number]
type User = Awaited<ReturnType<typeof requireUser>>

// The Settlr user a member is: linked members have one, and the owner's
// member is the owner.
export function memberUserId(group: Doc<'groups'>, member: Member) {
  return member.userId ?? (member.id === group.meMemberId ? group.userId : undefined)
}

/** The user behind the member who paid, if they're on Settlr. */
export function payerUserId(group: Doc<'groups'>, paidBy: string) {
  const payer = group.members.find((m) => m.id === paidBy)
  return payer && memberUserId(group, payer)
}

// Which member the viewer is (the owner, or a linked member).
export function viewerMemberId(group: Doc<'groups'>, userId: string) {
  return group.members.find((m) => memberUserId(group, m) === userId)?.id ?? null
}

// A group the caller owns or is a linked member of, or null if the id is
// malformed, missing or not theirs. Taking a string (not v.id) lets pages
// turn bad URLs into a 404.
export async function findGroup(ctx: QueryCtx, userId: string, groupId: string) {
  const id = ctx.db.normalizeId('groups', groupId)
  const group = id ? await ctx.db.get('groups', id) : null
  return group && viewerMemberId(group, userId) !== null ? group : null
}

export async function requireGroup(ctx: QueryCtx, userId: string, groupId: string) {
  const group = await findGroup(ctx, userId, groupId)
  if (!group) throw new ConvexError('That group doesn’t exist.')
  return group
}

// Only the owner can edit or delete a group.
async function requireOwnedGroup(ctx: QueryCtx, userId: string, groupId: string) {
  const group = await requireGroup(ctx, userId, groupId)
  if (group.userId !== userId) {
    throw new ConvexError('Only the person who created this group can change it.')
  }
  return group
}

// A trip's dates as typed: both or neither, the end on or after the start.
function tripDates(startDate: string | null | undefined, endDate: string | null | undefined) {
  if (!startDate && !endDate) return { startDate: undefined, endDate: undefined }
  if (!startDate || !endDate) throw new ConvexError('Give the trip both a first and a last day.')
  input.isoDate(startDate)
  input.isoDate(endDate)
  if (endDate < startDate) throw new ConvexError('The trip can’t end before it starts.')
  if (daysBetween(startDate, endDate) > 366) throw new ConvexError('A trip can last up to a year.')
  return { startDate, endDate }
}

// A member's stay dates: either end may be open.
function stayDates(name: string, from: string | null | undefined, to: string | null | undefined) {
  if (from) input.isoDate(from)
  if (to) input.isoDate(to)
  if (from && to && to < from) throw new ConvexError(`${name} can’t leave before arriving.`)
  return { from: from || undefined, to: to || undefined }
}

// Ids are never reused: a deleted expense in the trash or a recurring
// template may still name a member who has left.
function newMemberId() {
  return `m${newToken(4)}`
}

export function myNet(group: Doc<'groups'>, userId: string) {
  const id = viewerMemberId(group, userId)
  const me = group.members.find((m) => m.id === id)
  return me ? memberNet(me) : 0
}

// Keeps the groupMembers index in step with the linked members.
export async function syncMemberships(ctx: MutationCtx, group: Doc<'groups'>) {
  const wanted = new Set(
    group.members.map((m) => m.userId).filter((id): id is string => Boolean(id)),
  )
  wanted.delete(group.userId)
  const rows = await ctx.db
    .query('groupMembers')
    .withIndex('by_groupId', (q) => q.eq('groupId', group._id))
    .take(MAX_MEMBERS * 2)
  for (const row of rows) {
    if (wanted.has(row.userId)) wanted.delete(row.userId)
    else await ctx.db.delete('groupMembers', row._id)
  }
  for (const userId of wanted) {
    await ctx.db.insert('groupMembers', { groupId: group._id, userId })
  }
  return rows.map((row) => row.userId)
}

// The groups a user owns or is a linked member of, newest first.
export async function myGroups(ctx: QueryCtx, userId: string) {
  const [owned, memberships] = await Promise.all([
    ctx.db
      .query('groups')
      .withIndex('by_userId', (q) => q.eq('userId', userId))
      .order('desc')
      .take(MAX_GROUPS),
    ctx.db
      .query('groupMembers')
      .withIndex('by_userId', (q) => q.eq('userId', userId))
      .take(MAX_GROUPS),
  ])
  const joined = await Promise.all(
    memberships.map((m) => ctx.db.get('groups', m.groupId)),
  )
  return [
    ...owned,
    ...joined.filter(
      (g): g is Doc<'groups'> => g !== null && viewerMemberId(g, userId) !== null,
    ),
  ].sort((a, b) => b._creationTime - a._creationTime)
}

/** The caller's groups, newest first, with where they stand in each. */
export const list = query({
  args: {},
  handler: async (ctx) => {
    const { userId } = await requireUser(ctx)
    const groups = await myGroups(ctx, userId)
    return groups.map((group) => ({
      id: group._id,
      name: group.name,
      currency: group.currency,
      memberCount: group.members.length,
      expenseCount: group.expenseCount,
      totalCents: group.totalCents,
      myNetCents: myNet(group, userId),
      isOwner: group.userId === userId,
      archived: group.archived ?? false,
    }))
  },
})

/** A group with its members' balances, settle-up plan and insights. */
export const get = query({
  args: { groupId: v.string() },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const group = await findGroup(ctx, userId, args.groupId)
    if (!group) return null
    const isOwner = group.userId === userId
    const [upi, inviteRows] = await Promise.all([
      group.currency === 'INR'
        ? upiIds(
            ctx,
            group.members.flatMap((m) => memberUserId(group, m) ?? []),
          )
        : Promise.resolve(new Map<string, string>()),
      ctx.db
        .query('groupInvites')
        .withIndex('by_groupId', (q) => q.eq('groupId', group._id))
        .take(MAX_MEMBERS * 2),
    ])
    const invited = new Set(inviteRows.map((i) => i.memberId))
    return {
      id: group._id,
      name: group.name,
      currency: group.currency,
      isOwner,
      archived: group.archived ?? false,
      budgetCents: group.budgetCents ?? null,
      startDate: group.startDate ?? null,
      endDate: group.endDate ?? null,
      // Only the owner manages the links.
      inviteToken: isOwner ? (group.inviteToken ?? null) : null,
      shareToken: isOwner ? (group.shareToken ?? null) : null,
      // The viewer's own member, whoever they are.
      meMemberId: viewerMemberId(group, userId) ?? group.meMemberId,
      members: group.members.map(({ userId: memberUser, ...m }) => {
        const settlrUser = memberUser ?? (m.id === group.meMemberId ? group.userId : undefined)
        return {
          ...m,
          netCents: memberNet(m),
          linked: Boolean(memberUser) || m.id === group.meMemberId,
          // Added by email and not joined yet.
          invited: !memberUser && invited.has(m.id),
          upiId: settlrUser ? (upi.get(settlrUser) ?? null) : null,
        }
      }),
      settlements: settleUp(group.members),
      expenseCount: group.expenseCount,
      totalCents: group.totalCents,
      byCategory: Object.entries(group.byCategory)
        .map(([category, cents]) => ({ category, cents }))
        .sort((a, b) => b.cents - a.cents),
      byMonth: Object.entries(group.byMonth)
        .map(([month, cents]) => ({ month, cents }))
        .sort((a, b) => a.month.localeCompare(b.month)),
      lastExpenseAt: group.lastExpenseAt ?? null,
    }
  },
})

/**
 * For the owner's edit form: which of their connected friends each linked
 * member is (member id to friend id). Kept out of `get`, which every group
 * page subscribes to: friend documents change with every friend expense.
 */
export const memberFriends = query({
  args: { groupId: v.string() },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const group = await findGroup(ctx, userId, args.groupId)
    const result: Record<string, Id<'friends'>> = {}
    if (!group || group.userId !== userId) return result
    const friends = await ctx.db
      .query('friends')
      .withIndex('by_userId', (q) => q.eq('userId', userId))
      .take(500)
    const friendByUser = new Map(
      friends.flatMap((f) => (f.linkedUserId ? [[f.linkedUserId, f._id] as const] : [])),
    )
    for (const member of group.members) {
      const friendId = member.userId ? friendByUser.get(member.userId) : undefined
      if (friendId) result[member.id] = friendId
    }
    return result
  },
})

/**
 * A group's expenses, filtered and sorted, as a "show more" list: returns
 * up to `limit` rows and whether there are more.
 *
 * With `settled` and no filter, settled history (`lib/settled.ts`): what
 * was recorded after the last time nobody owed anything comes first, then
 * with `'show'` the rest, each row marked `settled` or not; `'hide'` leaves
 * the settled rows out. `settledThrough` is the date it was settled on.
 * Without `settled` it's the plain list, as older apps expect.
 */
export const expenses = query({
  args: {
    groupId: v.string(),
    q: v.string(),
    // 'all', a built-in category, or the id of one of your own.
    category: categoryFilterArg,
    paidBy: v.string(),
    sort: v.union(v.literal('date'), v.literal('amount')),
    order: v.union(v.literal('desc'), v.literal('asc')),
    limit: v.number(),
    settled: v.optional(v.union(v.literal('hide'), v.literal('show'))),
  },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const group = await findGroup(ctx, userId, args.groupId)
    if (!group) return { items: [], hasMore: false, settledThrough: null }
    const limit = input.listLimit(args.limit)
    const q = args.q.trim().slice(0, 100)
    const { builtIn, custom } = splitCategoryFilter(args.category)
    const page = async (rows: Array<Doc<'groupExpenses'>>, cut: SettledCut | null) => {
      const [cards, banks] = await Promise.all([ownCards(ctx, userId, rows), ownBanks(ctx, userId, rows)])
      return {
        items: rows.slice(0, limit).map((e) => ({
          id: e._id,
          description: e.description,
          amountCents: e.amountCents,
          paidBy: e.paidBy,
          splitAmong: e.splitAmong,
          splitMode: e.split?.mode ?? ('equal' as const),
          // How it was split, as typed (the edit dialog starts from it).
          split: e.split ?? null,
          owed: Object.fromEntries(shares(e, group.members.map((m) => m.id))),
          original: e.original ?? null,
          tags: e.tags ?? [],
          recurring: e.recurringId !== undefined,
          category: e.category,
          customCategory: e.customCategory ?? null,
          date: e.date,
          receiptId: e.receiptId ?? null,
          paymentMethod: e.paymentMethod ?? null,
          // Only its owner's to see.
          creditCardId: e.creditCardId && cards.has(e.creditCardId) ? e.creditCardId : null,
          bankAccountId: e.bankAccountId && banks.has(e.bankAccountId) ? e.bankAccountId : null,
          settled: isSettled(e, cut),
        })),
        hasMore: rows.length > limit,
        settledThrough: cut?.date ?? null,
      }
    }

    // Unfiltered, for an app that asks: what's still open first, then (when
    // shown) the settled history.
    const filtered = q !== '' || args.category !== 'all' || args.paidBy !== ''
    if (!filtered && args.settled) {
      const { cut, open } = await groupSettled(ctx, group)
      if (cut) {
        let rows = sortLikeIndex(open, args.sort, args.order).slice(0, limit + 1)
        if (args.settled === 'show' && rows.length <= limit) {
          const table = ctx.db.query('groupExpenses')
          const settled = await (
            args.sort === 'amount'
              ? table.withIndex('by_groupId_and_amountCents', (i) => i.eq('groupId', group._id))
              : table.withIndex('by_groupId_and_date', (i) => i.eq('groupId', group._id))
          )
            .order(args.order)
            .filter((f) => f.lte(f.field('_creationTime'), cut.at))
            .take(limit + 1 - rows.length)
          rows = [...rows, ...settled]
        }
        return await page(rows, cut)
      }
    }

    let rows: Array<Doc<'groupExpenses'>>
    if (q) {
      // Text search ranks by relevance; the requested sort is applied to
      // the matches that come back.
      rows = await ctx.db
        .query('groupExpenses')
        .withSearchIndex('search_description', (s) => {
          let search = s.search('description', q).eq('groupId', group._id)
          if (builtIn) search = search.eq('category', builtIn)
          if (args.paidBy) search = search.eq('paidBy', args.paidBy)
          return search
        })
        .take(limit + 1)
      if (custom) rows = rows.filter((e) => e.customCategory?.id === custom)
      const dir = args.order === 'asc' ? 1 : -1
      rows.sort((a, b) =>
        args.sort === 'amount'
          ? (a.amountCents - b.amountCents) * dir
          : a.date.localeCompare(b.date) * dir,
      )
    } else {
      // By date, a filter has an index of its own, so a narrow filter
      // doesn't read the whole group to fill the page. (Sorting by amount
      // with a filter still filters after the index.)
      const table = ctx.db.query('groupExpenses')
      const paidByFilter = args.paidBy
      const indexed =
        args.sort === 'amount'
          ? table.withIndex('by_groupId_and_amountCents', (i) => i.eq('groupId', group._id))
          : builtIn
            ? table.withIndex('by_groupId_and_category_and_date', (i) =>
                i.eq('groupId', group._id).eq('category', builtIn),
              )
            : args.paidBy
              ? table.withIndex('by_groupId_and_paidBy_and_date', (i) =>
                  i.eq('groupId', group._id).eq('paidBy', paidByFilter),
                )
              : table.withIndex('by_groupId_and_date', (i) => i.eq('groupId', group._id))
      rows = await indexed
        .order(args.order)
        .filter((f) =>
          f.and(
            builtIn ? f.eq(f.field('category'), builtIn) : true,
            custom ? f.eq(f.field('customCategory.id'), custom) : true,
            args.paidBy ? f.eq(f.field('paidBy'), args.paidBy) : true,
          ),
        )
        .take(limit + 1)
    }

    return await page(rows, null)
  },
})

/** One expense, for the edit form. Null if it's missing or not in a group of yours. */
export const expense = query({
  args: { groupId: v.string(), expenseId: v.string() },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const group = await findGroup(ctx, userId, args.groupId)
    const id = ctx.db.normalizeId('groupExpenses', args.expenseId)
    const expense = group && id ? await ctx.db.get('groupExpenses', id) : null
    if (!group || !expense || expense.groupId !== group._id) return null
    const [cards, banks] = await Promise.all([
      ownCards(ctx, userId, [expense]),
      ownBanks(ctx, userId, [expense]),
    ])
    return {
      id: expense._id,
      description: expense.description,
      amountCents: expense.amountCents,
      paidBy: expense.paidBy,
      splitAmong: expense.splitAmong,
      split: expense.split ?? null,
      original: expense.original ?? null,
      tags: expense.tags ?? [],
      recurring: Boolean(expense.recurringId),
      category: expense.category,
      customCategory: expense.customCategory ?? null,
      date: expense.date,
      receiptId: expense.receiptId ?? null,
      paymentMethod: expense.paymentMethod ?? null,
      creditCardId: expense.creditCardId && cards.has(expense.creditCardId) ? expense.creditCardId : null,
      bankAccountId: expense.bankAccountId && banks.has(expense.bankAccountId) ? expense.bankAccountId : null,
    }
  },
})

// How many recent payments `payments` returns.
const RECENT_PAYMENTS = 10

/**
 * A group's latest settle-up payments, newest first. `settled` marks those
 * from before the last time nobody owed anything, which the lists fold away.
 */
export const payments = query({
  args: { groupId: v.string() },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const group = await findGroup(ctx, userId, args.groupId)
    if (!group) return []
    const rows = await ctx.db
      .query('groupPayments')
      .withIndex('by_groupId_and_date', (q) => q.eq('groupId', group._id))
      .order('desc')
      .take(RECENT_PAYMENTS)
    const { cut } = rows.length > 0 ? await groupSettled(ctx, group) : { cut: null }
    const me = viewerMemberId(group, userId)
    return rows.map((p) => ({
      id: p._id,
      from: p.from,
      to: p.to,
      amountCents: p.amountCents,
      date: p.date,
      paymentMethod: p.paymentMethod ?? null,
      unconfirmed: p.unconfirmed ?? false,
      // The recipient confirms a payment someone else recorded.
      canConfirm: Boolean(p.unconfirmed) && p.to === me && p.recordedBy !== userId,
      canDelete: canDeletePayment(group, p, userId),
      settled: isSettled(p, cut),
    }))
  },
})

// A member typed into a group form: a name, or an email address. Someone
// added by email is linked straight away if they're one of the owner's
// connected friends (under the friend's name); anyone else is invited.
type TypedMember = { name: string; userId?: string; inviteEmail?: string }

function typedMember(raw: string, me: User, friends: Array<Doc<'friends'>>): TypedMember {
  if (!looksLikeEmail(raw)) return { name: input.text(raw, 'Member name', 40) }
  const email = input.email(raw)!
  if (me.email && sameEmail(email, me.email)) {
    throw new ConvexError('That’s your own email address. You’re already in the group.')
  }
  const friend = friends.find((f) => f.linkedUserId && f.email && sameEmail(f.email, email))
  if (friend) return { name: friend.name, userId: friend.linkedUserId }
  // Until they accept, the member goes by the address (or its first part,
  // if the address is too long for a name).
  const name = email.length <= 40 ? email : email.slice(0, email.indexOf('@')).slice(0, 40)
  return { name, inviteEmail: email }
}

async function myFriendRows(ctx: QueryCtx, userId: string) {
  return await ctx.db
    .query('friends')
    .withIndex('by_userId', (q) => q.eq('userId', userId))
    .take(500)
}

// Invites `email` to be member `memberId` of the group: the invite waits in
// their notifications (now or once they sign up) and they get an email.
async function inviteToGroup(
  ctx: MutationCtx,
  me: User,
  group: Doc<'groups'>,
  memberId: string,
  email: string,
) {
  const toEmail = emailKey(email)
  const invites = await ctx.db
    .query('groupInvites')
    .withIndex('by_groupId', (q) => q.eq('groupId', group._id))
    .take(MAX_MEMBERS * 2)
  if (invites.some((i) => i.toEmail === toEmail && i.memberId !== memberId)) {
    throw new ConvexError(`${email} is already invited to this group.`)
  }
  for (const old of invites) {
    if (old.memberId === memberId) await ctx.db.delete('groupInvites', old._id)
  }
  if (!(await withinLimit(ctx, `group-invite:${me.userId}`, GROUP_INVITES_PER_DAY, DAY))) {
    throw new ConvexError(`You can invite up to ${GROUP_INVITES_PER_DAY} people by email a day.`)
  }
  await ctx.db.insert('groupInvites', {
    groupId: group._id,
    memberId,
    toEmail,
    fromUserId: me.userId,
    fromName: me.name,
  })
  if (me.email) {
    await emailInvite(ctx, { to: email, fromName: me.name, fromEmail: me.email, groupName: group.name })
  }
}

// Drops invites for members who are gone or now linked to an account.
async function pruneInvites(ctx: MutationCtx, group: Doc<'groups'>) {
  const open = new Set(group.members.filter((m) => !memberUserId(group, m)).map((m) => m.id))
  const invites = await ctx.db
    .query('groupInvites')
    .withIndex('by_groupId', (q) => q.eq('groupId', group._id))
    .take(MAX_MEMBERS * 2)
  for (const invite of invites) {
    if (!open.has(invite.memberId)) await ctx.db.delete('groupInvites', invite._id)
  }
}

/**
 * Group invites waiting for `me`, newest first, with their groups. Leaves
 * out any that no longer apply: the group or member is gone, someone has
 * joined as that member, or you're in the group already.
 */
export async function pendingInvites(
  ctx: QueryCtx,
  me: { userId: string; email: string },
  take: number,
) {
  if (!me.email) return []
  const invites = await ctx.db
    .query('groupInvites')
    .withIndex('by_toEmail', (q) => q.eq('toEmail', emailKey(me.email)))
    .order('desc')
    .take(take)
  const result: Array<{ invite: Doc<'groupInvites'>; group: Doc<'groups'> }> = []
  for (const invite of invites) {
    if (invite.fromUserId === me.userId) continue
    const group = await ctx.db.get('groups', invite.groupId)
    if (!group || viewerMemberId(group, me.userId) !== null) continue
    const member = group.members.find((m) => m.id === invite.memberId)
    if (!member || memberUserId(group, member)) continue
    result.push({ invite, group })
  }
  return result
}

/**
 * Creates a group with the caller as its first member. A member given as an
 * email address is linked if they're a connected friend, otherwise invited.
 */
export const create = mutation({
  args: {
    name: v.string(),
    currency,
    members: v.array(v.string()),
    // A trip's first and last day (optional; both or neither).
    startDate: v.optional(v.string()),
    endDate: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<Id<'groups'>> => {
    const me = await requireUser(ctx)
    const { userId, name: myName } = me
    const name = input.text(args.name, 'Group name', 60)
    const trip = tripDates(args.startDate, args.endDate)
    const friends = args.members.some(looksLikeEmail) ? await myFriendRows(ctx, userId) : []
    const others = args.members.map((m) => typedMember(m, me, friends))
    const names = [myName, ...others.map((m) => m.name)]
    if (others.length < 1) {
      throw new ConvexError('Add at least one other member.')
    }
    if (names.length > MAX_MEMBERS) {
      throw new ConvexError(`A group can have up to ${MAX_MEMBERS} members.`)
    }
    if (new Set(names.map((n) => n.toLowerCase())).size !== names.length) {
      throw new ConvexError('Member names must be unique.')
    }
    const linked = others.flatMap((m) => m.userId ?? [])
    if (new Set(linked).size !== linked.length) {
      throw new ConvexError('The same person is listed twice.')
    }

    const existing = await ctx.db
      .query('groups')
      .withIndex('by_userId', (q) => q.eq('userId', userId))
      .take(MAX_GROUPS)
    if (existing.length >= MAX_GROUPS) {
      throw new ConvexError(`You can have up to ${MAX_GROUPS} groups.`)
    }

    const members: Array<Member> = names.map((memberName, i) => {
      const memberUser = i > 0 ? others[i - 1].userId : undefined
      return {
        id: `m${i + 1}`,
        name: memberName,
        paidCents: 0,
        owedCents: 0,
        ...(memberUser ? { userId: memberUser } : {}),
      }
    })
    const groupId = await ctx.db.insert('groups', {
      userId,
      name,
      currency: args.currency,
      members,
      meMemberId: members[0].id,
      expenseCount: 0,
      totalCents: 0,
      byCategory: {},
      byMonth: {},
      ...trip,
    })
    const group = (await ctx.db.get('groups', groupId))!
    if (linked.length > 0) {
      await syncMemberships(ctx, group)
      for (const memberUser of linked) {
        await notify(ctx, {
          userId: memberUser,
          kind: 'group_added',
          actorName: myName,
          groupId,
          groupName: name,
        })
      }
    }
    for (const [i, member] of others.entries()) {
      if (member.inviteEmail) {
        await inviteToGroup(ctx, me, group, members[i + 1].id, member.inviteEmail)
      }
    }
    return groupId
  },
})

// Above this many expenses, `update` won't scan to confirm a member is unused.
const MAX_SCAN_FOR_REMOVAL = 5000

/**
 * Edits a group: its name, its currency (only while it has no expenses) and
 * its members. `members` is the full new list: entries with an `id` keep
 * (and may rename) that member, entries without one are added, and members
 * left out are removed, which is only allowed for people who aren't part of
 * any expense. You can't remove yourself.
 */
export const update = mutation({
  args: {
    groupId: v.id('groups'),
    name: v.string(),
    currency,
    members: v.array(
      v.object({
        id: v.optional(v.string()),
        name: v.string(),
        // Link this member to one of your connected friends' accounts, or
        // null to unlink them. Absent keeps their current link (people who
        // joined through the invite link aren't your friends).
        friendId: v.optional(v.union(v.id('friends'), v.null())),
        // The days they were there: a date, null to clear it, or left out
        // (older clients) to keep what they have.
        from: v.optional(v.union(v.string(), v.null())),
        to: v.optional(v.union(v.string(), v.null())),
      }),
    ),
    // The trip's first and last day: dates, null to clear them, or left
    // out to keep them.
    startDate: v.optional(v.union(v.string(), v.null())),
    endDate: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx)
    const { userId, name: myName } = me
    const group = await requireOwnedGroup(ctx, userId, args.groupId)
    const name = input.text(args.name, 'Group name', 60)

    if (args.currency !== group.currency) {
      const payment = await ctx.db
        .query('groupPayments')
        .withIndex('by_groupId_and_date', (q) => q.eq('groupId', group._id))
        .first()
      if (group.expenseCount > 0 || payment !== null) {
        throw new ConvexError(
          'The currency can only change while the group has no expenses or payments.',
        )
      }
    }

    const current = new Map(group.members.map((m) => [m.id, m]))
    const kept = new Set<string>()
    for (const member of args.members) {
      if (member.id === undefined) continue
      if (!current.has(member.id)) {
        throw new ConvexError('That member is no longer in this group.')
      }
      if (kept.has(member.id)) throw new ConvexError('A member is listed twice.')
      kept.add(member.id)
    }
    if (!kept.has(group.meMemberId)) {
      throw new ConvexError('You can’t remove yourself from your own group.')
    }

    // Removing someone who is on an expense would change everyone's
    // balances, so only unused members can go.
    const removed = group.members.filter((m) => !kept.has(m.id))
    const onExpenses = removed.filter((m) => m.paidCents !== 0 || m.owedCents !== 0)
    if (onExpenses.length > 0) {
      throw new ConvexError(
        `${onExpenses[0].name} is part of expenses in this group. Delete those expenses before removing them.`,
      )
    }
    if (removed.length > 0) {
      const removedIds = new Set(removed.map((m) => m.id))
      // Bounded like the expense check below, so a group with a long
      // history can't push this past the read limits.
      const payments = await ctx.db
        .query('groupPayments')
        .withIndex('by_groupId_and_date', (q) => q.eq('groupId', group._id))
        .take(MAX_SCAN_FOR_REMOVAL + 1)
      if (payments.length > MAX_SCAN_FOR_REMOVAL) {
        throw new ConvexError('This group has too many payments to remove members.')
      }
      for (const payment of payments) {
        const hit = [payment.from, payment.to].find((id) => removedIds.has(id))
        if (hit) {
          const who = removed.find((m) => m.id === hit)?.name ?? 'A member'
          throw new ConvexError(
            `${who} is part of a settle-up payment. Delete that payment before removing them.`,
          )
        }
      }
    }
    if (removed.length > 0 && group.expenseCount > 0) {
      // Zero totals can still hide a 0¢ share of a tiny expense; check.
      if (group.expenseCount > MAX_SCAN_FOR_REMOVAL) {
        throw new ConvexError('This group has too many expenses to remove members.')
      }
      const removedIds = new Set(removed.map((m) => m.id))
      for await (const expense of ctx.db
        .query('groupExpenses')
        .withIndex('by_groupId_and_date', (q) => q.eq('groupId', group._id))) {
        const hit = [expense.paidBy, ...expense.splitAmong].find((id) =>
          removedIds.has(id),
        )
        if (hit) {
          const who = removed.find((m) => m.id === hit)?.name ?? 'A member'
          throw new ConvexError(
            `${who} is part of “${expense.description}”. Delete that expense before removing them.`,
          )
        }
      }
    }

    // Links can only point at your own connected friends.
    const myFriends = await myFriendRows(ctx, userId)
    const linkedUserOf = new Map(
      myFriends.flatMap((f) => (f.linkedUserId ? [[f._id, f.linkedUserId] as const] : [])),
    )
    const usedUsers = new Set<string>()

    // People to invite by email once the group is saved.
    const toInvite: Array<{ memberId: string; email: string }> = []

    const members = args.members.map((member): Member => {
      const isOwner = member.id === group.meMemberId
      const before = member.id !== undefined ? current.get(member.id) : undefined
      // A new member, or an unlinked one renamed, typed as an email address
      // (and not given a friend to link): link or invite them.
      const typed =
        !isOwner &&
        !member.friendId &&
        !(member.friendId === undefined && before?.userId) &&
        before?.name !== member.name.trim() &&
        looksLikeEmail(member.name)
          ? typedMember(member.name, me, myFriends)
          : null
      const memberName = isOwner
        ? before!.name
        : (typed?.name ?? input.text(member.name, 'Member name', 40))
      const base = before ?? { id: newMemberId(), paidCents: 0, owedCents: 0 }
      let memberUser: string | undefined
      if (typed) {
        memberUser = typed.userId
        if (typed.inviteEmail) toInvite.push({ memberId: base.id, email: typed.inviteEmail })
      } else if (!isOwner && member.friendId === undefined) {
        memberUser = (base as Member).userId
      } else if (!isOwner && member.friendId) {
        memberUser = linkedUserOf.get(member.friendId)
        if (!memberUser) {
          throw new ConvexError(
            `${memberName} can only be linked to a friend who has accepted your friend request.`,
          )
        }
      }
      if (memberUser) {
        if (usedUsers.has(memberUser)) {
          throw new ConvexError('The same person is linked to two members.')
        }
        usedUsers.add(memberUser)
      }
      const { userId: _, from: oldFrom, to: oldTo, ...rest } = base as Member
      const stay = stayDates(
        memberName,
        member.from === undefined ? oldFrom : member.from,
        member.to === undefined ? oldTo : member.to,
      )
      return {
        ...rest,
        name: memberName,
        ...(memberUser ? { userId: memberUser } : {}),
        ...(stay.from ? { from: stay.from } : {}),
        ...(stay.to ? { to: stay.to } : {}),
      }
    })

    if (members.length < 2) throw new ConvexError('A group needs at least two members.')
    if (members.length > MAX_MEMBERS) {
      throw new ConvexError(`A group can have up to ${MAX_MEMBERS} members.`)
    }
    if (new Set(members.map((m) => m.name.toLowerCase())).size !== members.length) {
      throw new ConvexError('Member names must be unique.')
    }

    const trip =
      args.startDate === undefined && args.endDate === undefined
        ? null
        : tripDates(
            args.startDate === undefined ? group.startDate : args.startDate,
            args.endDate === undefined ? group.endDate : args.endDate,
          )
    // New dates are a new trip: its end gets a nudge of its own.
    const tripChanged =
      trip !== null && (trip.endDate !== group.endDate || trip.startDate !== group.startDate)
    await ctx.db.patch('groups', group._id, {
      name,
      currency: args.currency,
      members,
      ...(trip ?? {}),
      ...(tripChanged ? { tripNudged: undefined, autoArchived: undefined } : {}),
    })
    const updated = (await ctx.db.get('groups', group._id))!
    await pruneInvites(ctx, updated)
    for (const { memberId, email } of toInvite) {
      await inviteToGroup(ctx, me, updated, memberId, email)
    }
    const before = new Set(await syncMemberships(ctx, updated))
    for (const member of members) {
      if (member.userId && !before.has(member.userId)) {
        await notify(ctx, {
          userId: member.userId,
          kind: 'group_added',
          actorName: myName,
          groupId: group._id,
          groupName: name,
        })
      }
    }
    return null
  },
})

/** Deletes a group and all of its expenses and payments. */
export const remove = mutation({
  args: { groupId: v.id('groups') },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const group = await requireOwnedGroup(ctx, userId, args.groupId)
    const memberships = await ctx.db
      .query('groupMembers')
      .withIndex('by_groupId', (q) => q.eq('groupId', group._id))
      .take(MAX_MEMBERS * 2)
    for (const row of memberships) await ctx.db.delete('groupMembers', row._id)
    const invites = await ctx.db
      .query('groupInvites')
      .withIndex('by_groupId', (q) => q.eq('groupId', group._id))
      .take(MAX_MEMBERS * 2)
    for (const row of invites) await ctx.db.delete('groupInvites', row._id)
    // Pay links and bills stop working with the group.
    const payLinks = await ctx.db
      .query('payLinks')
      .withIndex('by_groupId_and_memberId', (q) => q.eq('groupId', group._id))
      .take(MAX_MEMBERS * MAX_MEMBERS)
    for (const row of payLinks) await ctx.db.delete('payLinks', row._id)
    const bills = await ctx.db
      .query('bills')
      .withIndex('by_groupId_and_expenseId', (q) => q.eq('groupId', group._id))
      .take(500)
    for (const row of bills) await ctx.db.delete('bills', row._id)
    await ctx.db.delete('groups', group._id)
    await ctx.scheduler.runAfter(0, internal.groups.deleteExpenses, {
      groupId: group._id,
    })
    return null
  },
})

export const deleteExpenses = internalMutation({
  args: { groupId: v.id('groups') },
  handler: async (ctx, args) => {
    const batch = await ctx.db
      .query('groupExpenses')
      .withIndex('by_groupId_and_date', (q) => q.eq('groupId', args.groupId))
      .take(200)
    for (const row of batch) {
      await ctx.db.delete('groupExpenses', row._id)
      if (row.receiptId) await deleteReceipt(ctx, row.receiptId)
      const comments = await ctx.db
        .query('comments')
        .withIndex('by_expenseId', (q) => q.eq('expenseId', row._id))
        .take(200)
      for (const c of comments) await ctx.db.delete('comments', c._id)
    }
    if (batch.length === 200) {
      await ctx.scheduler.runAfter(0, internal.groups.deleteExpenses, args)
      return null
    }
    // Expenses are gone; now the payments, in batches too.
    const payments = await ctx.db
      .query('groupPayments')
      .withIndex('by_groupId_and_date', (q) => q.eq('groupId', args.groupId))
      .take(200)
    for (const row of payments) await ctx.db.delete('groupPayments', row._id)
    if (payments.length === 200) {
      await ctx.scheduler.runAfter(0, internal.groups.deleteExpenses, args)
      return null
    }
    // Then the activity log.
    const activity = await ctx.db
      .query('activity')
      .withIndex('by_groupId', (q) => q.eq('groupId', args.groupId))
      .take(200)
    for (const row of activity) await ctx.db.delete('activity', row._id)
    if (activity.length === 200) {
      await ctx.scheduler.runAfter(0, internal.groups.deleteExpenses, args)
    }
    return null
  },
})

const expenseFields = {
  description: v.string(),
  amountCents: v.number(),
  paidBy: v.string(),
  splitAmong: v.array(v.string()),
  category,
  // One of your own categories (null for none); left out, the expense
  // keeps the one it has (see lib/categories.ts).
  customCategoryId: customCategoryArg,
  date: v.string(),
  // Absent: split equally between `splitAmong`.
  split: v.optional(groupSplitInput),
  original: v.optional(original),
  tags: v.optional(v.array(v.string())),
  // Cash, UPI or card; null for none; left out keeps it.
  paymentMethod: paymentMethodArg,
  // When you paid: one of your credit cards; null for none; left out keeps it.
  creditCardId: creditCardArg,
  // When you paid by UPI: the bank account it came from; null for none; left out keeps it.
  bankAccountId: bankAccountArg,
}

type ExpenseInput = {
  description: string
  amountCents: number
  paidBy: string
  splitAmong: Array<string>
  category: Doc<'groupExpenses'>['category']
  date: string
  split?: typeof groupSplitInput.type
  original?: typeof original.type
  tags?: Array<string>
}

// Checks an expense's fields against the group and cleans them up.
export function checkExpense(group: Doc<'groups'>, args: ExpenseInput) {
  const order = group.members.map((m) => m.id)
  const memberIds = new Set(order)
  if (!memberIds.has(args.paidBy)) {
    throw new ConvexError('The payer is not a member of this group.')
  }
  const amountCents = input.amount(args.amountCents)
  let splitAmong = [...new Set(args.splitAmong)]
  let split: Doc<'groupExpenses'>['split']
  if (args.split) {
    const resolved = resolveSplit(order, amountCents, args.split)
    split = resolved.split
    splitAmong = resolved.splitAmong
  } else {
    if (splitAmong.length === 0) {
      throw new ConvexError('Split between at least one person.')
    }
    if (!splitAmong.every((id) => memberIds.has(id))) {
      throw new ConvexError('Expenses can only be split between group members.')
    }
  }
  if (args.original) {
    const o = args.original
    if (o.currency === group.currency) {
      throw new ConvexError('The original currency is already the group’s currency.')
    }
    input.amount(o.amountCents)
    if (!Number.isFinite(o.rate) || o.rate <= 0 || o.rate > 1_000_000) {
      throw new ConvexError('Enter a valid exchange rate.')
    }
  }
  return {
    groupId: group._id,
    description: input.text(args.description, 'Description', 80),
    amountCents,
    paidBy: args.paidBy,
    splitAmong,
    split,
    original: args.original,
    tags: input.tags(args.tags),
    category: args.category,
    date: input.isoDate(args.date),
  }
}

type ExpenseEffect = Pick<Doc<'groupExpenses'>, 'amountCents' | 'paidBy' | 'splitAmong' | 'split'>

// What an expense means for one member: what they paid minus their share.
function memberEffect(group: Doc<'groups'>, expense: ExpenseEffect, memberId: string) {
  const owed = shares(expense, group.members.map((m) => m.id))
  return (memberId === expense.paidBy ? expense.amountCents : 0) - (owed.get(memberId) ?? 0)
}

function isPartOf(expense: ExpenseEffect, memberId: string) {
  return expense.paidBy === memberId || expense.splitAmong.includes(memberId)
}

// What a group expense or payment took from the bank account of the member
// who paid (`paidBy`), for `moveBalances`.
const fromBankOf = (group: Doc<'groups'>, paidBy: string, row: FromBank) => ({
  bankAccountId: row.bankAccountId,
  bankCents: row.bankCents,
  owner: payerUserId(group, paidBy),
})

type NewGroupExpense = Omit<Doc<'groupExpenses'>, '_id' | '_creationTime'>

/**
 * Inserts a checked expense, updates the group's totals and tells everyone
 * on Settlr who's part of it. Shared by the form, recurring expenses, the
 * Splitwise import and restoring from the trash.
 */
export async function insertGroupExpense(
  ctx: MutationCtx,
  me: User,
  group: Doc<'groups'>,
  expense: NewGroupExpense,
  { quiet = false, restored = false } = {},
) {
  const expenseId = await ctx.db.insert('groupExpenses', expense)
  await moveBalances(ctx, null, fromBankOf(group, expense.paidBy, expense))
  await ctx.db.patch('groups', group._id, {
    ...applyGroupExpense(group, expense, 1),
    lastExpenseAt: Date.now(),
  })
  await logActivity(ctx, {
    groupId: group._id,
    actorName: me.name,
    kind: restored ? 'expense_restored' : 'expense_added',
    description: expense.description,
    amountCents: expense.amountCents,
    expenseId,
  })
  if (quiet) return expenseId

  // Tell everyone on Settlr who's part of it (except whoever added it)
  // what it means for them: paid minus their share.
  for (const member of group.members) {
    const memberUser = memberUserId(group, member)
    if (!memberUser || memberUser === me.userId) continue
    if (!isPartOf(expense, member.id)) continue
    await notify(ctx, {
      userId: memberUser,
      kind: 'group_expense',
      actorName: me.name,
      description: expense.description,
      amountCents: memberEffect(group, expense, member.id),
      currency: group.currency,
      groupId: group._id,
      groupName: group.name,
    })
  }
  return expenseId
}

export const addExpense = mutation({
  args: { groupId: v.id('groups'), ...expenseFields, receiptId: v.optional(v.id('receipts')) },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx)
    const group = await requireGroup(ctx, me.userId, args.groupId)
    const checked = checkExpense(group, args)
    const expense = {
      ...checked,
      ...(await categoryFields(ctx, me.userId, args)),
      receiptId: await attachReceipt(ctx, me.userId, args.receiptId),
      ...(await paidWith(ctx, me.userId, args, { ...checked, currency: group.currency }, {
        payer: checked.paidBy === viewerMemberId(group, me.userId),
      })),
    }
    const expenseId = await insertGroupExpense(ctx, me, group, expense)
    await rememberHabit(ctx, me.userId, habitTarget.group(group._id), {
      description: expense.description,
      category: expense.category,
      customCategoryId: expense.customCategory?.id,
      paidBy: expense.paidBy,
      // An equal split is remembered; others are typed fresh each time.
      splitAmong: expense.split ? undefined : expense.splitAmong,
    })
    return expenseId
  },
})

// Whether two splits come to the same share for everyone.
function sameShares(a: Record<string, number>, b: Record<string, number>) {
  return Object.keys({ ...a, ...b }).every((id) => (a[id] ?? 0) === (b[id] ?? 0))
}

/**
 * Edits an expense. Any member can, like adding or deleting one. `receiptId`
 * is the receipt it should end up with. What the Android app can't edit yet
 * is kept: tags and the currency it was paid in when they're left out, and
 * an itemised bill's lines when they come back as the same amounts.
 */
export const updateExpense = mutation({
  args: {
    expenseId: v.id('groupExpenses'),
    ...expenseFields,
    // null: not paid in another currency; left out keeps what's there.
    original: v.optional(v.union(original, v.null())),
    receiptId: v.union(v.id('receipts'), v.null()),
  },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx)
    const old = await ctx.db.get('groupExpenses', args.expenseId)
    const group = old ? await findGroup(ctx, me.userId, old.groupId) : null
    if (!old || !group) throw new ConvexError('That expense doesn’t exist.')
    // The amount as paid only holds for the total it was converted into.
    const sameAmount = args.amountCents === old.amountCents
    const checked = checkExpense(group, {
      ...args,
      original: args.original === undefined && sameAmount ? old.original : (args.original ?? undefined),
      tags: input.editedTags(args.tags, old.tags),
    })
    if (
      old.split?.mode === 'items' &&
      checked.split?.mode === 'exact' &&
      sameAmount &&
      sameShares(checked.split.owed, old.split.owed)
    ) {
      checked.split = old.split
    }
    const next = {
      ...checked,
      ...(await categoryFields(ctx, me.userId, args, old)),
      receiptId: await attachReceipt(ctx, me.userId, args.receiptId, old.receiptId),
      recurringId: old.recurringId,
      ...(await paidWith(ctx, me.userId, args, { ...checked, currency: group.currency }, {
        payer: checked.paidBy === viewerMemberId(group, me.userId),
        existing: old,
        stillPaidBy: checked.paidBy === old.paidBy ? payerUserId(group, old.paidBy) : undefined,
      })),
    }
    await ctx.db.replace('groupExpenses', old._id, next)
    await moveBalances(ctx, fromBankOf(group, old.paidBy, old), fromBankOf(group, next.paidBy, next))
    const without = { ...group, ...applyGroupExpense(group, old, -1) }
    await ctx.db.patch('groups', group._id, applyGroupExpense(without, next, 1))
    await logActivity(ctx, {
      groupId: group._id,
      actorName: me.name,
      kind: 'expense_updated',
      description:
        old.amountCents !== next.amountCents
          ? `${next.description} (was ${old.amountCents / 100})`
          : next.description,
      amountCents: next.amountCents,
      expenseId: old._id,
    })

    // Tell everyone on Settlr who was or is part of it where they stand now.
    for (const member of group.members) {
      const memberUser = memberUserId(group, member)
      if (!memberUser || memberUser === me.userId) continue
      if (!isPartOf(old, member.id) && !isPartOf(next, member.id)) continue
      await notify(ctx, {
        userId: memberUser,
        kind: 'group_expense_updated',
        actorName: me.name,
        description: next.description,
        amountCents: memberEffect(group, next, member.id),
        currency: group.currency,
        groupId: group._id,
        groupName: group.name,
      })
    }
    return null
  },
})

/**
 * Deletes an expense into the trash (restorable for 30 days; returns the
 * trash row for the toast's Undo). Its comments go with it.
 */
export const removeExpense = mutation({
  args: { expenseId: v.id('groupExpenses') },
  handler: async (ctx, args): Promise<Id<'trash'>> => {
    const me = await requireUser(ctx)
    const expense = await ctx.db.get('groupExpenses', args.expenseId)
    const group = expense ? await findGroup(ctx, me.userId, expense.groupId) : null
    if (!expense || !group) throw new ConvexError('That expense doesn’t exist.')
    await ctx.db.delete('groupExpenses', expense._id)
    await moveBalances(ctx, fromBankOf(group, expense.paidBy, expense), null)
    await ctx.db.patch('groups', group._id, applyGroupExpense(group, expense, -1))
    const comments = await ctx.db
      .query('comments')
      .withIndex('by_expenseId', (q) => q.eq('expenseId', expense._id))
      .take(500)
    for (const c of comments) await ctx.db.delete('comments', c._id)
    await logActivity(ctx, {
      groupId: group._id,
      actorName: me.name,
      kind: 'expense_deleted',
      description: expense.description,
      amountCents: expense.amountCents,
    })
    // Tell whoever's part of it, so a deletion can't go unnoticed. (Old
    // Android releases only know the existing kinds; `group_payment` shows
    // its description as it is.)
    for (const member of group.members) {
      const memberUser = memberUserId(group, member)
      if (!memberUser || memberUser === me.userId || !isPartOf(expense, member.id)) continue
      await notify(ctx, {
        userId: memberUser,
        kind: 'group_payment',
        actorName: me.name,
        description: `${me.name} deleted “${expense.description}”`,
        amountCents: expense.amountCents,
        currency: group.currency,
        groupId: group._id,
        groupName: group.name,
      })
    }
    return await ctx.db.insert('trash', {
      userId: me.userId,
      deletedByName: me.name,
      groupId: group._id,
      description: expense.description,
      amountCents: expense.amountCents,
      currency: group.currency,
      where: group.name,
      item: {
        kind: 'group',
        groupId: group._id,
        expense: {
          description: expense.description,
          amountCents: expense.amountCents,
          paidBy: expense.paidBy,
          splitAmong: expense.splitAmong,
          category: expense.category,
          customCategory: expense.customCategory,
          date: expense.date,
          receiptId: expense.receiptId,
          split: expense.split,
          original: expense.original,
          tags: expense.tags,
          recurringId: expense.recurringId,
          paymentMethod: expense.paymentMethod,
          creditCardId: expense.creditCardId,
          bankAccountId: expense.bankAccountId,
          bankCents: expense.bankCents,
        },
      },
    })
  },
})

/**
 * Records a settle-up payment from one member to another. Any member can,
 * like adding an expense. A linked recipient who didn't record it is asked
 * to confirm it.
 */
export const addPayment = mutation({
  args: {
    groupId: v.id('groups'),
    from: v.string(),
    to: v.string(),
    amountCents: v.number(),
    date: v.string(),
    paymentMethod: paymentMethodArg,
    // When you're the one paying, by UPI: the bank account it comes from.
    bankAccountId: bankAccountArg,
  },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx)
    const group = await requireGroup(ctx, me.userId, args.groupId)
    return await insertGroupPayment(ctx, me, group, args)
  },
})

export async function insertGroupPayment(
  ctx: MutationCtx,
  me: User,
  group: Doc<'groups'>,
  args: {
    from: string
    to: string
    amountCents: number
    date: string
    paymentMethod?: Doc<'groupPayments'>['paymentMethod'] | null
    bankAccountId?: Id<'bankAccounts'> | null
  },
) {
  const memberIds = new Set(group.members.map((m) => m.id))
  if (!memberIds.has(args.from) || !memberIds.has(args.to)) {
    throw new ConvexError('Payments can only be between group members.')
  }
  if (args.from === args.to) {
    throw new ConvexError('Pick two different people.')
  }
  const recipient = group.members.find((m) => m.id === args.to)!
  const recipientUser = memberUserId(group, recipient)
  const amountCents = input.amount(args.amountCents)
  const paymentMethod = args.bankAccountId ? 'upi' : input.paymentMethod(args.paymentMethod)
  const payment = {
    groupId: group._id,
    from: args.from,
    to: args.to,
    amountCents,
    date: input.isoDate(args.date),
    recordedBy: me.userId,
    unconfirmed: recipientUser !== undefined && recipientUser !== me.userId ? true : undefined,
    paymentMethod,
    ...(await paidFrom(
      ctx,
      me.userId,
      args.bankAccountId,
      paymentMethod,
      { currency: group.currency, amountCents },
      { payer: args.from === viewerMemberId(group, me.userId) },
    )),
  }
  const paymentId = await ctx.db.insert('groupPayments', payment)
  await moveBalances(ctx, null, fromBankOf(group, payment.from, payment))
  await ctx.db.patch('groups', group._id, applyGroupPayment(group, payment, 1))

  const nameOf = (id: string) => group.members.find((m) => m.id === id)?.name ?? 'Someone'
  await logActivity(ctx, {
    groupId: group._id,
    actorName: me.name,
    kind: 'payment_added',
    description: `${nameOf(payment.from)} paid ${nameOf(payment.to)}`,
    amountCents: payment.amountCents,
  })

  // Tell the payer and the recipient (if they're on Settlr and didn't
  // record it themselves).
  for (const member of group.members) {
    if (member.id !== payment.from && member.id !== payment.to) continue
    const memberUser = memberUserId(group, member)
    if (!memberUser || memberUser === me.userId) continue
    await notify(ctx, {
      userId: memberUser,
      kind: 'group_payment',
      actorName: me.name,
      description:
        member.id === payment.to
          ? `${nameOf(payment.from)} paid you${payment.unconfirmed ? ' (confirm it in the group)' : ''}`
          : `You paid ${nameOf(payment.to)}`,
      amountCents: payment.amountCents,
      currency: group.currency,
      groupId: group._id,
      groupName: group.name,
    })
  }
  return paymentId
}

async function requirePayment(ctx: QueryCtx, userId: string, paymentId: Id<'groupPayments'>) {
  const payment = await ctx.db.get('groupPayments', paymentId)
  const group = payment ? await findGroup(ctx, userId, payment.groupId) : null
  if (!payment || !group) throw new ConvexError('That payment doesn’t exist.')
  return { payment, group }
}

/**
 * Whether `userId` may delete `payment`. Deleting a payment makes its payer
 * owe again, so the payer (whom it only costs) and the group's owner always
 * may; whoever recorded it may until the recipient has confirmed it. Other
 * members can't. The recipient answers unconfirmed payments with
 * `answerPayment` instead.
 */
export function canDeletePayment(
  group: Doc<'groups'>,
  payment: Doc<'groupPayments'>,
  userId: string,
) {
  if (group.userId === userId) return true
  const userOf = (memberId: string) => {
    const member = group.members.find((m) => m.id === memberId)
    return member ? memberUserId(group, member) : undefined
  }
  if (userOf(payment.from) === userId) return true
  if (payment.recordedBy !== userId) return false
  const recipient = userOf(payment.to)
  const confirmedByRecipient =
    recipient !== undefined && recipient !== userId && !payment.unconfirmed
  return !confirmedByRecipient
}

/** Deletes a settle-up payment, putting the balances back. */
export const removePayment = mutation({
  args: { paymentId: v.id('groupPayments') },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx)
    const { payment, group } = await requirePayment(ctx, me.userId, args.paymentId)
    if (!canDeletePayment(group, payment, me.userId)) {
      throw new ConvexError(
        'Only the person who paid, whoever recorded it (until it’s confirmed) or the group’s owner can delete this payment.',
      )
    }
    await ctx.db.delete('groupPayments', payment._id)
    await moveBalances(ctx, fromBankOf(group, payment.from, payment), null)
    await ctx.db.patch('groups', group._id, applyGroupPayment(group, payment, -1))
    const nameOf = (id: string) => group.members.find((m) => m.id === id)?.name ?? 'Someone'
    await logActivity(ctx, {
      groupId: group._id,
      actorName: me.name,
      kind: 'payment_deleted',
      description: `Deleted a payment: ${nameOf(payment.from)} paid ${nameOf(payment.to)}`,
      amountCents: payment.amountCents,
    })
    // Tell the payer and the recipient.
    for (const member of group.members) {
      if (member.id !== payment.from && member.id !== payment.to) continue
      const memberUser = memberUserId(group, member)
      if (!memberUser || memberUser === me.userId) continue
      await notify(ctx, {
        userId: memberUser,
        kind: 'group_payment',
        actorName: me.name,
        description:
          member.id === payment.from
            ? `${me.name} deleted your payment to ${nameOf(payment.to)}`
            : `${me.name} deleted ${nameOf(payment.from)}’s payment to you`,
        amountCents: payment.amountCents,
        currency: group.currency,
        groupId: group._id,
        groupName: group.name,
      })
    }
    return null
  },
})

/**
 * The recipient answers a payment someone else recorded: confirming keeps
 * it, rejecting ("I didn't get it") deletes it. The recorder is told.
 */
export const answerPayment = mutation({
  args: { paymentId: v.id('groupPayments'), confirm: v.boolean() },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx)
    const { payment, group } = await requirePayment(ctx, me.userId, args.paymentId)
    if (!payment.unconfirmed || viewerMemberId(group, me.userId) !== payment.to) {
      throw new ConvexError('Only the person who got this payment can confirm it.')
    }
    if (args.confirm) {
      await ctx.db.patch('groupPayments', payment._id, { unconfirmed: undefined })
    } else {
      await ctx.db.delete('groupPayments', payment._id)
      await moveBalances(ctx, fromBankOf(group, payment.from, payment), null)
      await ctx.db.patch('groups', group._id, applyGroupPayment(group, payment, -1))
    }
    await logActivity(ctx, {
      groupId: group._id,
      actorName: me.name,
      kind: args.confirm ? 'payment_confirmed' : 'payment_deleted',
      description: args.confirm ? 'Confirmed a payment' : 'Said a payment never arrived',
      amountCents: payment.amountCents,
    })
    if (payment.recordedBy && payment.recordedBy !== me.userId) {
      await notify(ctx, {
        userId: payment.recordedBy,
        kind: args.confirm ? 'payment_confirmed' : 'payment_rejected',
        actorName: me.name,
        amountCents: payment.amountCents,
        currency: group.currency,
        groupId: group._id,
        groupName: group.name,
      })
    }
    return null
  },
})

/** Reminds a linked member who owes money in the group (you must be owed). */
export const remindMember = mutation({
  args: { groupId: v.id('groups'), memberId: v.string() },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx)
    const group = await requireGroup(ctx, me.userId, args.groupId)
    const meId = viewerMemberId(group, me.userId)
    const plan = settleUp(group.members).find(
      (s) => s.from === args.memberId && s.to === meId,
    )
    if (!plan) throw new ConvexError('They don’t owe you anything here.')
    const member = group.members.find((m) => m.id === args.memberId)!
    const memberUser = memberUserId(group, member)
    if (!memberUser) {
      throw new ConvexError(`${member.name} isn’t on Settlr, so they can’t get a reminder.`)
    }
    const recent = await ctx.db
      .query('notifications')
      .withIndex('by_userId', (q) =>
        q.eq('userId', memberUser).gt('_creationTime', Date.now() - REMIND_EVERY_MS),
      )
      .take(200)
    if (recent.some((n) => n.kind === 'reminder' && n.groupId === group._id)) {
      throw new ConvexError(`${member.name} was already reminded today.`)
    }
    await notify(ctx, {
      userId: memberUser,
      kind: 'reminder',
      actorName: me.name,
      description: `You owe ${me.name} in ${group.name}`,
      amountCents: plan.amountCents,
      currency: group.currency,
      groupId: group._id,
      groupName: group.name,
    })
    return null
  },
})

/** Archives or unarchives a group (owner only). It must be settled to archive. */
export const setArchived = mutation({
  args: { groupId: v.id('groups'), archived: v.boolean() },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const group = await requireOwnedGroup(ctx, userId, args.groupId)
    if (args.archived && group.members.some((m) => memberNet(m) !== 0)) {
      throw new ConvexError('Settle up everyone before archiving the group.')
    }
    await ctx.db.patch('groups', group._id, { archived: args.archived || undefined })
    return null
  },
})

/** Sets or clears the group's total budget (owner only). */
export const setBudget = mutation({
  args: { groupId: v.id('groups'), budgetCents: v.union(v.number(), v.null()) },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const group = await requireOwnedGroup(ctx, userId, args.groupId)
    if (args.budgetCents !== null) await requirePro(ctx, userId, 'Group budgets are')
    await ctx.db.patch('groups', group._id, {
      budgetCents: args.budgetCents === null ? undefined : input.amount(args.budgetCents),
    })
    return null
  },
})

/**
 * Turns the join link or the read-only share link on (a new token, so an
 * old link stops working) or off. Owner only.
 */
export const setLink = mutation({
  args: {
    groupId: v.id('groups'),
    link: v.union(v.literal('invite'), v.literal('share')),
    enabled: v.boolean(),
  },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const group = await requireOwnedGroup(ctx, userId, args.groupId)
    const token = args.enabled ? newToken() : undefined
    await ctx.db.patch(
      'groups',
      group._id,
      args.link === 'invite' ? { inviteToken: token } : { shareToken: token },
    )
    return token ?? null
  },
})

async function groupByInvite(ctx: QueryCtx, token: string) {
  if (!/^[0-9a-f]{32}$/.test(token)) return null
  return await ctx.db
    .query('groups')
    .withIndex('by_inviteToken', (q) => q.eq('inviteToken', token))
    .unique()
}

/** What the join page shows: the group and which members are free to claim. */
export const invite = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const group = await groupByInvite(ctx, args.token)
    if (!group) return null
    return {
      groupId: group._id,
      name: group.name,
      currency: group.currency,
      alreadyMember: viewerMemberId(group, userId) !== null,
      invitedBy: group.members.find((m) => m.id === group.meMemberId)?.name ?? null,
      memberCount: group.members.length,
      // Members nobody has claimed yet (not the owner, not linked).
      open: group.members
        .filter((m) => !memberUserId(group, m))
        .map((m) => ({ id: m.id, name: m.name })),
      full: group.members.length >= MAX_MEMBERS,
    }
  },
})

/**
 * Joins a group through its invite link: as one of the unclaimed members
 * (keeping their history), or as a new member under your name.
 */
export const join = mutation({
  args: { token: v.string(), memberId: v.union(v.string(), v.null()) },
  handler: async (ctx, args): Promise<Id<'groups'>> => {
    const me = await requireUser(ctx)
    const group = await groupByInvite(ctx, args.token)
    if (!group) throw new ConvexError('This invite link no longer works. Ask for a new one.')
    if (viewerMemberId(group, me.userId) !== null) return group._id
    let members: Array<Member>
    let joinedAs: string
    if (args.memberId) {
      const member = group.members.find((m) => m.id === args.memberId)
      if (!member || memberUserId(group, member)) {
        throw new ConvexError('Someone has already joined as that member.')
      }
      members = group.members.map((m) => (m.id === member.id ? { ...m, userId: me.userId } : m))
      joinedAs = member.name
    } else {
      if (group.members.length >= MAX_MEMBERS) {
        throw new ConvexError(`A group can have up to ${MAX_MEMBERS} members.`)
      }
      let name = me.name
      const taken = new Set(group.members.map((m) => m.name.toLowerCase()))
      for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${me.name} ${n}`
      members = [
        ...group.members,
        { id: newMemberId(), name, paidCents: 0, owedCents: 0, userId: me.userId },
      ]
      joinedAs = name
    }
    await ctx.db.patch('groups', group._id, { members })
    await syncMemberships(ctx, (await ctx.db.get('groups', group._id))!)
    await logActivity(ctx, {
      groupId: group._id,
      actorName: me.name,
      kind: 'member_joined',
      description: joinedAs === me.name ? 'Joined the group' : `Joined as ${joinedAs}`,
    })
    await notify(ctx, {
      userId: group.userId,
      kind: 'group_joined',
      actorName: me.name,
      description: joinedAs === me.name ? undefined : `as ${joinedAs}`,
      groupId: group._id,
      groupName: group.name,
    })
    return group._id
  },
})

// A group invite addressed to the caller, or an error.
async function requireInvite(ctx: QueryCtx, me: User, inviteId: Id<'groupInvites'>) {
  const invite = await ctx.db.get('groupInvites', inviteId)
  if (!invite || !me.email || !sameEmail(invite.toEmail, me.email) || invite.fromUserId === me.userId) {
    throw new ConvexError('That invite is no longer available.')
  }
  return invite
}

/**
 * Accepts a group invite: you become the member you were added as (keeping
 * their history), and the group shows up in your list.
 */
export const acceptInvite = mutation({
  args: { inviteId: v.id('groupInvites') },
  handler: async (ctx, args): Promise<Id<'groups'>> => {
    const me = await requireUser(ctx)
    const invite = await requireInvite(ctx, me, args.inviteId)
    await ctx.db.delete('groupInvites', invite._id)
    const group = await ctx.db.get('groups', invite.groupId)
    if (group && viewerMemberId(group, me.userId) !== null) return group._id
    const member = group?.members.find((m) => m.id === invite.memberId)
    if (!group || !member || memberUserId(group, member)) {
      throw new ConvexError('That invite is no longer available.')
    }
    // Added under their email address: take your name instead.
    let joinedAs = member.name
    if (looksLikeEmail(member.name)) {
      const taken = new Set(
        group.members.filter((m) => m.id !== member.id).map((m) => m.name.toLowerCase()),
      )
      joinedAs = me.name.slice(0, 40)
      for (let n = 2; taken.has(joinedAs.toLowerCase()); n++) joinedAs = `${me.name.slice(0, 36)} ${n}`
    }
    const members = group.members.map((m) =>
      m.id === member.id ? { ...m, name: joinedAs, userId: me.userId } : m,
    )
    await ctx.db.patch('groups', group._id, { members })
    await syncMemberships(ctx, (await ctx.db.get('groups', group._id))!)
    await logActivity(ctx, {
      groupId: group._id,
      actorName: me.name,
      kind: 'member_joined',
      description: 'Accepted the invite',
    })
    await notify(ctx, {
      userId: group.userId,
      kind: 'group_joined',
      actorName: me.name,
      groupId: group._id,
      groupName: group.name,
    })
    return group._id
  },
})

/** Declines a group invite. The member stays in the group, just unlinked. */
export const declineInvite = mutation({
  args: { inviteId: v.id('groupInvites') },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx)
    const invite = await requireInvite(ctx, me, args.inviteId)
    await ctx.db.delete('groupInvites', invite._id)
    return null
  },
})

/**
 * The public, read-only view of a group behind its share link: balances,
 * the settle-up plan and the latest expenses. No sign-in needed.
 */
export const shared = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    if (!/^[0-9a-f]{32}$/.test(args.token)) return null
    const group = await ctx.db
      .query('groups')
      .withIndex('by_shareToken', (q) => q.eq('shareToken', args.token))
      .unique()
    if (!group) return null
    const order = group.members.map((m) => m.id)
    const expenses = await ctx.db
      .query('groupExpenses')
      .withIndex('by_groupId_and_date', (q) => q.eq('groupId', group._id))
      .order('desc')
      .take(100)
    return {
      name: group.name,
      currency: group.currency,
      totalCents: group.totalCents,
      expenseCount: group.expenseCount,
      members: group.members.map((m) => ({ id: m.id, name: m.name, netCents: memberNet(m) })),
      settlements: settleUp(group.members),
      expenses: expenses.map((e) => ({
        id: e._id,
        description: e.description,
        amountCents: e.amountCents,
        paidBy: e.paidBy,
        category: e.category,
        customCategory: e.customCategory ?? null,
        date: e.date,
        owed: Object.fromEntries(shares(e, order)),
      })),
    }
  },
})

/** A group's activity log, newest first. */
export const activity = query({
  args: { groupId: v.string(), limit: v.number() },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const group = await findGroup(ctx, userId, args.groupId)
    if (!group) return []
    const rows = await ctx.db
      .query('activity')
      .withIndex('by_groupId', (q) => q.eq('groupId', group._id))
      .order('desc')
      .take(input.listLimit(args.limit))
    return rows.map((a) => ({
      id: a._id,
      at: a._creationTime,
      actorName: a.actorName,
      kind: a.kind,
      description: a.description,
      amountCents: a.amountCents ?? null,
      expenseId: a.expenseId ?? null,
    }))
  },
})

/** Comments on a group expense, oldest first. */
export const comments = query({
  args: { expenseId: v.string() },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const id = ctx.db.normalizeId('groupExpenses', args.expenseId)
    const expense = id ? await ctx.db.get('groupExpenses', id) : null
    const group = expense ? await findGroup(ctx, userId, expense.groupId) : null
    if (!expense || !group) return []
    const rows = await ctx.db
      .query('comments')
      .withIndex('by_expenseId', (q) => q.eq('expenseId', expense._id))
      .take(200)
    return rows.map((c) => ({
      id: c._id,
      at: c._creationTime,
      name: c.name,
      body: c.body,
      mine: c.userId === userId,
    }))
  },
})

export const addComment = mutation({
  args: { expenseId: v.id('groupExpenses'), body: v.string() },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx)
    const expense = await ctx.db.get('groupExpenses', args.expenseId)
    const group = expense ? await findGroup(ctx, me.userId, expense.groupId) : null
    if (!expense || !group) throw new ConvexError('That expense doesn’t exist.')
    const body = input.text(args.body, 'Comment', 500)
    if (!(await withinLimit(ctx, `comment:${me.userId}`, COMMENTS_PER_HOUR, HOUR))) {
      throw new ConvexError('You’re commenting too fast. Try again in a while.')
    }
    await ctx.db.insert('comments', {
      groupId: group._id,
      expenseId: expense._id,
      userId: me.userId,
      name: me.name,
      body,
    })
    await logActivity(ctx, {
      groupId: group._id,
      actorName: me.name,
      kind: 'comment',
      description: `On “${expense.description}”: ${body.slice(0, 80)}`,
      expenseId: expense._id,
    })
    // Tell whoever's part of it.
    for (const member of group.members) {
      const memberUser = memberUserId(group, member)
      if (!memberUser || memberUser === me.userId || !isPartOf(expense, member.id)) continue
      await notify(ctx, {
        userId: memberUser,
        kind: 'comment',
        actorName: me.name,
        description: `On “${expense.description}”: ${body.slice(0, 120)}`,
        groupId: group._id,
        groupName: group.name,
      })
    }
    return null
  },
})

export const removeComment = mutation({
  args: { commentId: v.id('comments') },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const comment = await ctx.db.get('comments', args.commentId)
    if (!comment || comment.userId !== userId) {
      throw new ConvexError('You can only delete your own comments.')
    }
    await ctx.db.delete('comments', comment._id)
    return null
  },
})
