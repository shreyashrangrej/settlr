import { v } from 'convex/values'

import { query } from './_generated/server'
import { myGroups, viewerMemberId } from './groups'
import { requireUser } from './lib/auth'
import * as input from './lib/input'
import { myFriendShare, shares } from './lib/ledger'
import { PAYMENT_METHOD_LABELS, type PaymentMethod } from '@settlr/shared/schemas'

const methodLabel = (m: PaymentMethod | undefined) => (m ? PAYMENT_METHOD_LABELS[m] : '')

// Rows for the CSV export: every expense and settle-up payment you're part
// of between two dates (inclusive), oldest first. The browser turns them
// into a file.

// Each source reads one more than this, so `truncated` sees when it's over.
const MAX_ROWS = 5000

export const range = query({
  args: { from: v.string(), to: v.string(), groupId: v.optional(v.id('groups')) },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const from = input.isoDate(args.from)
    const to = input.isoDate(args.to)
    type Row = {
      date: string
      type: 'expense' | 'payment'
      description: string
      category: string
      where: string
      paidBy: string
      amountCents: number
      currency: string
      shareCents: number | null
      tags: string
      // How it was paid: 'Cash', 'UPI', 'Credit card', or '' if not noted.
      paymentMethod: string
    }
    const rows: Array<Row> = []

    const [personal, entries, allGroups] = await Promise.all([
      args.groupId
        ? Promise.resolve([])
        : ctx.db
            .query('personalExpenses')
            .withIndex('by_userId_and_date', (q) =>
              q.eq('userId', userId).gte('date', from).lte('date', to),
            )
            .take(MAX_ROWS + 1),
      args.groupId
        ? Promise.resolve([])
        : ctx.db
            .query('friendEntries')
            .withIndex('by_userId_and_date', (q) =>
              q.eq('userId', userId).gte('date', from).lte('date', to),
            )
            .take(MAX_ROWS + 1),
      myGroups(ctx, userId),
    ])

    for (const e of personal) {
      rows.push({
        date: e.date,
        type: 'expense',
        description: e.description,
        category: e.customCategory?.name ?? e.category,
        where: 'Personal',
        paidBy: 'You',
        amountCents: e.amountCents,
        currency: e.currency,
        shareCents: e.amountCents,
        tags: (e.tags ?? []).join(' '),
        paymentMethod: methodLabel(e.paymentMethod),
      })
    }

    const uniqueFriendIds = [...new Set(entries.map((e) => e.friendId))]
    const friendDocs = await Promise.all(uniqueFriendIds.map((id) => ctx.db.get('friends', id)))
    const names = new Map(
      uniqueFriendIds.map((id, i) => [id, friendDocs[i]?.name ?? 'Friend'] as const),
    )
    for (const e of entries) {
      const friend = names.get(e.friendId) ?? 'Friend'
      rows.push({
        date: e.date,
        type: e.kind,
        description: e.kind === 'expense' ? e.description : (e.note ?? 'Payment'),
        category: e.kind === 'expense' ? (e.customCategory?.name ?? e.category) : '',
        where: friend,
        paidBy: e.paidBy === 'me' ? 'You' : friend,
        amountCents: e.amountCents,
        currency: e.currency,
        shareCents: e.kind === 'expense' ? myFriendShare(e) : null,
        tags: e.kind === 'expense' ? (e.tags ?? []).join(' ') : '',
        paymentMethod: methodLabel(e.paymentMethod),
      })
    }

    const groups = allGroups
      .filter((g) => !args.groupId || g._id === args.groupId)
      .flatMap((group) => {
        const me = viewerMemberId(group, userId)
        return me ? [{ group, me }] : []
      })

    // Query groups in small parallel batches and stop as soon as the export
    // crosses `MAX_ROWS`, so large all-time exports stay well within Convex
    // transaction read limits.
    const GROUP_BATCH = 8
    for (let i = 0; i < groups.length && rows.length <= MAX_ROWS; i += GROUP_BATCH) {
      const batch = groups.slice(i, i + GROUP_BATCH)
      const batchResults = await Promise.all(
        batch.map(async ({ group, me }) => {
          const [expenses, payments] = await Promise.all([
            group.expenseCount > 0
              ? ctx.db
                  .query('groupExpenses')
                  .withIndex('by_groupId_and_date', (q) =>
                    q.eq('groupId', group._id).gte('date', from).lte('date', to),
                  )
                  .take(MAX_ROWS + 1)
              : Promise.resolve([]),
            ctx.db
              .query('groupPayments')
              .withIndex('by_groupId_and_date', (q) =>
                q.eq('groupId', group._id).gte('date', from).lte('date', to),
              )
              .take(MAX_ROWS + 1),
          ])
          return { group, me, expenses, payments }
        }),
      )
      for (const { group, me, expenses, payments } of batchResults) {
        const order = group.members.map((m) => m.id)
        const nameOf = (id: string) =>
          id === me ? 'You' : (group.members.find((m) => m.id === id)?.name ?? 'Former member')
        for (const e of expenses) {
          rows.push({
            date: e.date,
            type: 'expense',
            description: e.description,
            category: e.customCategory?.name ?? e.category,
            where: group.name,
            paidBy: nameOf(e.paidBy),
            amountCents: e.amountCents,
            currency: group.currency,
            shareCents: shares(e, order).get(me) ?? 0,
            tags: (e.tags ?? []).join(' '),
            paymentMethod: methodLabel(e.paymentMethod),
          })
        }
        for (const p of payments) {
          rows.push({
            date: p.date,
            type: 'payment',
            description: `${nameOf(p.from)} paid ${nameOf(p.to)}`,
            category: '',
            where: group.name,
            paidBy: nameOf(p.from),
            amountCents: p.amountCents,
            currency: group.currency,
            shareCents: null,
            tags: '',
            paymentMethod: methodLabel(p.paymentMethod),
          })
        }
        if (rows.length > MAX_ROWS) break
      }
    }
    rows.sort((a, b) => a.date.localeCompare(b.date))
    return { rows: rows.slice(0, MAX_ROWS), truncated: rows.length > MAX_ROWS }
  },
})
