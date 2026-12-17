import { ConvexError, v } from 'convex/values'

import {
  CARD_NAME_MAX,
  FIRST_BILL,
  LAST_BILL,
  MAX_CREDIT_CARDS,
  billingCycle,
  type BillingCycle,
} from '@settlr/shared/cards'
import { internal } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import { internalMutation, mutation, query, type QueryCtx } from './_generated/server'
import { friendItem, groupItem, personalItem, type MonthItem } from './expenses'
import { viewerMemberId } from './groups'
import { requireUser } from './lib/auth'
import { memberMap } from './lib/family'
import * as input from './lib/input'
import { currency } from './lib/validators'

// Credit cards: each has the day its bill is generated (`statementDay`) and
// the day it's due. Any expense you paid with one (personal, with a friend
// or in a group, as long as you paid) points at it with `creditCardId`, so
// a card adds up its next bill: everything dated after the last statement
// up to and including the next statement day. The whole amount counts, not
// your share: it's what the card was charged. The cycle math is in
// packages/shared/src/cards.ts. Cards are free.

type Currency = Doc<'creditCards'>['currency']
type FriendExpense = Extract<Doc<'friendEntries'>, { kind: 'expense' }>

// Per source, more than any one bill has.
const MAX_PER_SOURCE = 1000
// Expenses read across all of someone's cards at once, well under what one
// query may read.
const READ_BUDGET = 24_000
const perSource = (cards: number) =>
  Math.min(MAX_PER_SOURCE, Math.floor(READ_BUDGET / (Math.max(cards, 1) * 3)))

/** Groups read once per query, however many cards and expenses share them. */
type GroupCache = Map<Id<'groups'>, Promise<Doc<'groups'> | null>>

/** A card as pickers and pages show it. */
function cardView(card: Doc<'creditCards'>) {
  return {
    id: card._id,
    name: card.name,
    last4: card.last4 ?? null,
    statementDay: card.statementDay,
    dueDay: card.dueDay,
    currency: card.currency,
    limitCents: card.limitCents ?? null,
  }
}
export type CardView = ReturnType<typeof cardView>

async function cardsOf(ctx: QueryCtx, userId: string) {
  const rows = await ctx.db
    .query('creditCards')
    .withIndex('by_userId', (q) => q.eq('userId', userId))
    .take(MAX_CREDIT_CARDS)
  return rows.sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }))
}

async function findCard(ctx: QueryCtx, userId: string, cardId: string) {
  const id = ctx.db.normalizeId('creditCards', cardId)
  const card = id ? await ctx.db.get('creditCards', id) : null
  return card && card.userId === userId ? card : null
}

/**
 * Everything put on `card` dated `from` to `to` (inclusive), from each
 * source: the newest `max` of each if there are more. A group expense only
 * counts while the card's owner is still the member who paid it, since
 * someone who was taken out of a group can't see into it any more.
 */
async function charges(
  ctx: QueryCtx,
  card: Doc<'creditCards'>,
  from: string,
  to: string,
  { max = MAX_PER_SOURCE, groups = new Map() }: { max?: number; groups?: GroupCache } = {},
) {
  const [personal, entries, groupRows] = await Promise.all([
    ctx.db
      .query('personalExpenses')
      .withIndex('by_creditCardId_and_date', (q) =>
        q.eq('creditCardId', card._id).gte('date', from).lte('date', to),
      )
      .order('desc')
      .take(max + 1),
    ctx.db
      .query('friendEntries')
      .withIndex('by_creditCardId_and_date', (q) =>
        q.eq('creditCardId', card._id).gte('date', from).lte('date', to),
      )
      .order('desc')
      .take(max + 1),
    ctx.db
      .query('groupExpenses')
      .withIndex('by_creditCardId_and_date', (q) =>
        q.eq('creditCardId', card._id).gte('date', from).lte('date', to),
      )
      .order('desc')
      .take(max + 1),
  ])
  const truncated = [personal, entries, groupRows].some((rows) => rows.length > max)
  const friendRows = entries
    .slice(0, max)
    .filter((e): e is FriendExpense => e.kind === 'expense' && e.userId === card.userId)
  const readGroup = (id: Id<'groups'>) => {
    const read = groups.get(id) ?? ctx.db.get('groups', id)
    groups.set(id, read)
    return read
  }
  const group = await Promise.all(
    groupRows.slice(0, max).map(async (expense) => {
      const doc = await readGroup(expense.groupId)
      return doc && viewerMemberId(doc, card.userId) === expense.paidBy
        ? { expense, group: doc }
        : null
    }),
  )
  return {
    personal: personal.slice(0, max).filter((e) => e.userId === card.userId),
    friend: friendRows,
    group: group.filter((g) => g !== null),
    truncated,
  }
}
type Charges = Awaited<ReturnType<typeof charges>>

/** What a set of charges adds up to, per currency (the card's own first). */
function totalsOf(rows: Array<{ currency: Currency; cents: number }>, main: Currency) {
  const sums = new Map<Currency, number>()
  for (const r of rows) sums.set(r.currency, (sums.get(r.currency) ?? 0) + r.cents)
  return [...sums]
    .map(([currency, cents]) => ({ currency, cents }))
    .sort((a, b) => Number(b.currency === main) - Number(a.currency === main) || b.cents - a.cents)
}

function amounts(c: Charges) {
  return [
    ...c.personal.map((e) => ({ date: e.date, currency: e.currency, cents: e.amountCents })),
    ...c.friend.map((e) => ({ date: e.date, currency: e.currency, cents: e.amountCents })),
    ...c.group.map(({ expense, group }) => ({
      date: expense.date,
      currency: group.currency,
      cents: expense.amountCents,
    })),
  ]
}

function bill(cycle: BillingCycle, rows: ReturnType<typeof amounts>, main: Currency) {
  const inCycle = rows.filter((r) => r.date >= cycle.start && r.date <= cycle.end)
  return { ...cycle, totals: totalsOf(inCycle, main), count: inCycle.length }
}

/** Your cards, by name, for the expense form's "Paid with" menu. */
export const mine = query({
  args: {},
  handler: async (ctx) => {
    const { userId } = await requireUser(ctx)
    return (await cardsOf(ctx, userId)).map(cardView)
  },
})

/**
 * Every card with its next bill (the cycle `today` is in, still adding up)
 * and its last one (generated, maybe not yet due). `today` is the
 * viewer's date, from the page.
 */
export const overview = query({
  args: { today: v.string() },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const today = input.isoDate(args.today)
    const cards = await cardsOf(ctx, userId)
    const opts = { max: perSource(cards.length), groups: new Map() }
    return await Promise.all(
      cards.map(async (card) => {
        const next = billingCycle(today, card)
        const last = billingCycle(today, card, -1)
        const found = await charges(ctx, card, last.start, next.end, opts)
        const rows = amounts(found)
        return {
          ...cardView(card),
          next: bill(next, rows, card.currency),
          last: bill(last, rows, card.currency),
          truncated: found.truncated,
        }
      }),
    )
  },
})

/**
 * How many cards you have and what their next bills add up to, per
 * currency: the Android app's Spending tab, which stays subscribed, so it
 * only reads the bills still adding up.
 */
export const nextBills = query({
  args: { today: v.string() },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const today = input.isoDate(args.today)
    const cards = await cardsOf(ctx, userId)
    const opts = { max: perSource(cards.length), groups: new Map() }
    const rows = await Promise.all(
      cards.map(async (card) => {
        const { start, end } = billingCycle(today, card)
        return amounts(await charges(ctx, card, start, end, opts))
      }),
    )
    const all = rows.flat()
    const totals = cards.length > 0 ? totalsOf(all, cards[0].currency) : []
    return { cards: cards.length, totals: totals.sort((a, b) => b.cents - a.cents) }
  },
})

/**
 * One card and one of its bills: `offset` 0 is the next bill (the cycle
 * `today` is in), -1 the last one generated, and so on. Its expenses are
 * shaped like `expenses.month` items. Null if the card is missing or not
 * yours.
 */
export const statement = query({
  args: { cardId: v.string(), today: v.string(), offset: v.number() },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const card = await findCard(ctx, userId, args.cardId)
    if (!card) return null
    const today = input.isoDate(args.today)
    if (!Number.isInteger(args.offset) || args.offset < FIRST_BILL || args.offset > LAST_BILL) {
      throw new ConvexError('That bill is out of range.')
    }
    const cycle = billingCycle(today, card, args.offset)
    const found = await charges(ctx, card, cycle.start, cycle.end)
    const friendIds = [...new Set(found.friend.map((e) => e.friendId))]
    const [members, friendDocs] = await Promise.all([
      found.personal.some((e) => e.familyMemberId)
        ? memberMap(ctx, userId)
        : Promise.resolve(new Map<string, { id: string; name: string }>()),
      Promise.all(friendIds.map((id) => ctx.db.get('friends', id))),
    ])
    const friends = new Map(friendDocs.filter((f) => f !== null).map((f) => [f._id, f]))
    const items: Array<MonthItem> = [
      ...found.personal.map((e) => personalItem(e, members)),
      ...found.friend.flatMap((e) => {
        const friend = friends.get(e.friendId)
        return friend ? [friendItem(e, friend)] : []
      }),
      ...found.group.map(({ expense, group }) =>
        groupItem(expense, group, viewerMemberId(group, userId) ?? expense.paidBy),
      ),
    ].sort((a, b) => b.date.localeCompare(a.date) || b._creationTime - a._creationTime)
    return {
      card: cardView(card),
      offset: args.offset,
      ...bill(cycle, amounts(found), card.currency),
      // The whole amount was charged, so `amountCents` is what counts.
      items: items.map(({ _creationTime: _, ...item }) => item),
      truncated: found.truncated,
    }
  },
})

const fields = {
  name: v.string(),
  last4: v.optional(v.string()),
  statementDay: v.number(),
  dueDay: v.number(),
  currency,
  limitCents: v.optional(v.union(v.number(), v.null())),
}

function day(value: number, label: string) {
  if (!Number.isInteger(value) || value < 1 || value > 31) {
    throw new ConvexError(`${label} must be a day of the month (1 to 31).`)
  }
  return value
}

async function checked(
  ctx: QueryCtx,
  userId: string,
  args: {
    name: string
    last4?: string
    statementDay: number
    dueDay: number
    currency: Currency
    limitCents?: number | null
  },
  self?: Id<'creditCards'>,
) {
  const name = input.text(args.name, 'Name', CARD_NAME_MAX)
  const last4 = args.last4?.trim() || undefined
  if (last4 !== undefined && !/^\d{4}$/.test(last4)) {
    throw new ConvexError('Enter the last 4 digits of the card, or leave them out.')
  }
  const statementDay = day(args.statementDay, 'The statement day')
  const dueDay = day(args.dueDay, 'The due day')
  const limitCents = args.limitCents == null ? undefined : input.amount(args.limitCents)
  const mine = await cardsOf(ctx, userId)
  const same = (c: Doc<'creditCards'>) =>
    c._id !== self &&
    c.name.localeCompare(name, 'en', { sensitivity: 'base' }) === 0 &&
    (c.last4 ?? '') === (last4 ?? '')
  if (mine.some(same)) throw new ConvexError(`You already have a card called ${name}.`)
  return {
    count: mine.length,
    card: {
      name,
      last4,
      statementDay,
      dueDay,
      currency: args.currency,
      limitCents,
    },
  }
}

export const create = mutation({
  args: fields,
  handler: async (ctx, args): Promise<Id<'creditCards'>> => {
    const { userId } = await requireUser(ctx)
    const { count, card } = await checked(ctx, userId, args)
    if (count >= MAX_CREDIT_CARDS) {
      throw new ConvexError(`You can add up to ${MAX_CREDIT_CARDS} cards.`)
    }
    return await ctx.db.insert('creditCards', { userId, ...card })
  },
})

async function requireCard(ctx: QueryCtx, userId: string, cardId: Id<'creditCards'>) {
  const card = await ctx.db.get('creditCards', cardId)
  if (!card || card.userId !== userId) throw new ConvexError('That card doesn’t exist.')
  return card
}

/** Renames a card or changes its days, currency or limit. */
export const update = mutation({
  args: { cardId: v.id('creditCards'), ...fields },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const row = await requireCard(ctx, userId, args.cardId)
    const { card } = await checked(ctx, userId, args, row._id)
    await ctx.db.patch('creditCards', row._id, card)
    return null
  },
})

/**
 * Removes a card. Its expenses stay, still paid by card; they're taken off
 * it in the background (`unlink`).
 */
export const remove = mutation({
  args: { cardId: v.id('creditCards') },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const card = await requireCard(ctx, userId, args.cardId)
    await ctx.db.delete('creditCards', card._id)
    await ctx.scheduler.runAfter(0, internal.creditCards.unlink, {
      cardId: card._id,
      table: 0,
      cursor: null,
    })
    return null
  },
})

const TABLES = ['personalExpenses', 'friendEntries', 'groupExpenses'] as const
const BATCH = 200

/** Takes a removed card off its expenses, a page at a time. */
export const unlink = internalMutation({
  args: {
    cardId: v.id('creditCards'),
    table: v.number(),
    cursor: v.union(v.string(), v.null()),
  },
  handler: async (ctx, args) => {
    const name = TABLES[args.table]
    if (!name) return null
    const opts = { numItems: BATCH, cursor: args.cursor }
    const page =
      name === 'personalExpenses'
        ? await ctx.db
            .query('personalExpenses')
            .withIndex('by_creditCardId_and_date', (q) => q.eq('creditCardId', args.cardId))
            .paginate(opts)
        : name === 'friendEntries'
          ? await ctx.db
              .query('friendEntries')
              .withIndex('by_creditCardId_and_date', (q) => q.eq('creditCardId', args.cardId))
              .paginate(opts)
          : await ctx.db
              .query('groupExpenses')
              .withIndex('by_creditCardId_and_date', (q) => q.eq('creditCardId', args.cardId))
              .paginate(opts)
    for (const doc of page.page) {
      await ctx.db.patch(name, doc._id, { creditCardId: undefined })
    }
    await ctx.scheduler.runAfter(0, internal.creditCards.unlink, {
      cardId: args.cardId,
      ...(page.isDone
        ? { table: args.table + 1, cursor: null }
        : { table: args.table, cursor: page.continueCursor }),
    })
    return null
  },
})
