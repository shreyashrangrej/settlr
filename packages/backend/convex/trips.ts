import { v } from 'convex/values'

import { addDays, tripDates } from '@settlr/shared/trip'
import { internalMutation, query } from './_generated/server'
import { requireUser } from './lib/auth'
import { logActivity } from './lib/activity'
import { memberNet } from './lib/ledger'
import { habitKey } from './lib/habits'
import { notify } from './lib/notify'
import { findGroup, memberUserId } from './groups'

// Trips: a group with a first and last day (`startDate`, `endDate`). While
// it runs, the group page shows each day's spending against a daily budget;
// when it ends, whoever still owes is nudged to settle, and once everyone
// is square the group archives itself. Trip Wrapped looks back at it.

// Most expenses read for a trip's days or its Wrapped.
const MAX_EXPENSES = 5000

/** A trip's spending per day, with the daily budget (the group budget over its days). */
export const daily = query({
  args: { groupId: v.string() },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const group = await findGroup(ctx, userId, args.groupId)
    if (!group?.startDate || !group.endDate) return null
    const { startDate, endDate } = group
    const rows = await ctx.db
      .query('groupExpenses')
      .withIndex('by_groupId_and_date', (q) =>
        q.eq('groupId', group._id).gte('date', startDate).lte('date', endDate),
      )
      .take(MAX_EXPENSES)
    const byDay = new Map<string, number>()
    for (const e of rows) byDay.set(e.date, (byDay.get(e.date) ?? 0) + e.amountCents)
    const days = tripDates(startDate, endDate).map((date) => ({
      date,
      cents: byDay.get(date) ?? 0,
    }))
    return {
      startDate,
      endDate,
      days,
      totalCents: days.reduce((acc, d) => acc + d.cents, 0),
      dailyBudgetCents: group.budgetCents ? Math.floor(group.budgetCents / days.length) : null,
    }
  },
})

/**
 * A look back at a group (a trip, or any group): the totals, the priciest
 * day, the biggest expense, who covered the most, the top category and the
 * thing bought most often. Null for a group that isn't yours.
 */
export const wrapped = query({
  args: { groupId: v.string() },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const group = await findGroup(ctx, userId, args.groupId)
    if (!group) return null
    const byDay = new Map<string, number>()
    const byWhat = new Map<string, { description: string; count: number }>()
    let biggest: { description: string; amountCents: number; date: string } | null = null
    let read = 0
    for await (const e of ctx.db
      .query('groupExpenses')
      .withIndex('by_groupId_and_date', (q) => q.eq('groupId', group._id))) {
      if (++read > MAX_EXPENSES) break
      byDay.set(e.date, (byDay.get(e.date) ?? 0) + e.amountCents)
      const key = habitKey(e.description)
      const seen = byWhat.get(key)
      byWhat.set(key, { description: seen?.description ?? e.description, count: (seen?.count ?? 0) + 1 })
      if (!biggest || e.amountCents > biggest.amountCents) {
        biggest = { description: e.description, amountCents: e.amountCents, date: e.date }
      }
    }
    const days = [...byDay].map(([date, cents]) => ({ date, cents })).sort((a, b) => a.date.localeCompare(b.date))
    const priciestDay = days.reduce<{ date: string; cents: number } | null>(
      (best, d) => (!best || d.cents > best.cents ? d : best),
      null,
    )
    const favourite = [...byWhat.values()].reduce<{ description: string; count: number } | null>(
      (best, w) => (w.count >= 2 && (!best || w.count > best.count) ? w : best),
      null,
    )
    const topPayer = group.members.reduce<(typeof group.members)[number] | null>(
      (best, m) => (m.paidCents > 0 && (!best || m.paidCents > best.paidCents) ? m : best),
      null,
    )
    const topCategory = Object.entries(group.byCategory)
      .filter(([, cents]) => cents > 0)
      .sort((a, b) => b[1] - a[1])[0]
    const firstDate = group.startDate ?? days[0]?.date ?? null
    const lastDate = group.endDate ?? days.at(-1)?.date ?? null
    const dayCount =
      firstDate && lastDate ? Math.max(1, tripDates(firstDate, lastDate).length) : days.length
    return {
      name: group.name,
      currency: group.currency,
      isTrip: Boolean(group.startDate && group.endDate),
      startDate: firstDate,
      endDate: lastDate,
      totalCents: group.totalCents,
      expenseCount: group.expenseCount,
      memberCount: group.members.length,
      dayCount,
      perPersonCents: Math.round(group.totalCents / group.members.length),
      perDayCents: dayCount > 0 ? Math.round(group.totalCents / dayCount) : 0,
      priciestDay,
      biggest,
      topPayer: topPayer ? { name: topPayer.name, paidCents: topPayer.paidCents } : null,
      topCategory: topCategory ? { category: topCategory[0], cents: topCategory[1] } : null,
      favourite,
      members: group.members.map((m) => ({
        id: m.id,
        name: m.name,
        paidCents: m.paidCents,
        shareCents: m.owedCents,
      })),
      days,
    }
  },
})

// Trips that ended this long ago still get checked for squaring up.
const SETTLE_WINDOW_DAYS = 60

/**
 * Daily: for trips that have ended, nudges whoever still owes (once per
 * trip), and archives a trip once everyone is square (once: unarchiving it
 * keeps it out of the way of this).
 */
export const endTrips = internalMutation({
  args: {},
  handler: async (ctx) => {
    const today = new Date().toISOString().slice(0, 10)
    const ended = await ctx.db
      .query('groups')
      .withIndex('by_endDate', (q) =>
        q.gte('endDate', addDays(today, -SETTLE_WINDOW_DAYS)).lt('endDate', today),
      )
      .take(1000)
    for (const group of ended) {
      if (group.members.every((m) => memberNet(m) === 0)) {
        if (!group.archived && !group.autoArchived && group.expenseCount > 0) {
          await ctx.db.patch('groups', group._id, { archived: true, autoArchived: true })
          await logActivity(ctx, {
            groupId: group._id,
            actorName: 'Settlr',
            kind: 'group_updated',
            description: 'Archived the trip: everyone is square',
          })
        }
        continue
      }
      if (group.tripNudged) continue
      for (const member of group.members) {
        const net = memberNet(member)
        const memberUser = memberUserId(group, member)
        if (net >= 0 || !memberUser) continue
        await notify(ctx, {
          userId: memberUser,
          kind: 'reminder',
          actorName: 'Settlr',
          description: `${group.name} has ended. Time to settle up`,
          amountCents: -net,
          currency: group.currency,
          groupId: group._id,
          groupName: group.name,
        })
      }
      await ctx.db.patch('groups', group._id, { tripNudged: true })
    }
    return null
  },
})
