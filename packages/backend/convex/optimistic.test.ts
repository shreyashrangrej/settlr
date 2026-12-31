import type { OptimisticLocalStore } from 'convex/browser'
import { getFunctionName, type FunctionReference } from 'convex/server'
import { describe, expect, test } from 'vitest'

import { addFriendExpense, addGroupExpense, addPersonalExpense, isPending, place } from '../optimistic'
import { api } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { as, givePro, setup } from './test.setup'

// The row both apps show the moment you add an expense must be the one the
// server ends up with, or it would change under you when the answer comes.
// So each test runs the real mutation beside the guess and compares.

type Queries = Array<[FunctionReference<'query'>, Record<string, unknown>]>

/** What the client has loaded, as `withOptimisticUpdate` hands it over. */
async function loaded(user: ReturnType<typeof as>, queries: Queries) {
  const rows = await Promise.all(
    queries.map(async ([query, args]) => ({
      name: getFunctionName(query),
      args,
      value: (await user.query(query, args)) as unknown,
    })),
  )
  const find = (query: FunctionReference<'query'>, args: unknown) =>
    rows.find((r) => r.name === getFunctionName(query) && JSON.stringify(r.args) === JSON.stringify(args ?? {}))
  const store = {
    getQuery: (query: FunctionReference<'query'>, args: unknown) => find(query, args)?.value,
    getAllQueries: (query: FunctionReference<'query'>) =>
      rows.filter((r) => r.name === getFunctionName(query)),
    setQuery: (query: FunctionReference<'query'>, args: unknown, value: unknown) => {
      find(query, args)!.value = value
    },
  } as unknown as OptimisticLocalStore
  return { store, get: (i: number) => rows[i].value as { items: Array<Record<string, unknown>> } }
}

/** A list's rows without what only the server can know: ids and the clock. */
function rowsOf(list: { items: Array<Record<string, unknown>> }) {
  return list.items.map(({ id, _id, key, _creationTime, ...row }) =>
    // As it goes over the wire, where undefined fields are left out.
    JSON.parse(JSON.stringify(row)),
  )
}

const month = (more: Record<string, unknown> = {}) => ({
  month: '2026-03',
  q: '',
  category: 'all',
  source: 'all',
  sort: 'date',
  order: 'desc',
  limit: 50,
  ...more,
})
const list = (more: Record<string, unknown> = {}) => ({
  q: '',
  category: 'all',
  paidBy: '',
  sort: 'date',
  order: 'desc',
  limit: 50,
  ...more,
})
const dinner = {
  description: ' Dinner ',
  amountCents: 1001,
  category: 'food' as const,
  date: '2026-03-14',
  tags: ['trip'],
}

describe('showing a new expense before the server answers', () => {
  test('a personal expense looks like the saved one', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    await givePro(t, 'Alice')
    const memberId = await alice.mutation(api.family.create, { name: 'Mia', relation: 'child' })
    const customCategoryId = await alice.mutation(api.categories.create, {
      name: 'Books',
      icon: 'book-open',
      hue: 'blue',
    })
    for (const date of ['2026-03-01', '2026-03-14', '2026-03-20']) {
      await alice.mutation(api.personal.add, { ...dinner, description: `On ${date}`, currency: 'EUR', date })
    }
    const queries: Queries = [
      [api.personal.month, { month: '2026-03' }],
      [api.expenses.month, month()],
      [api.family.member, { memberId, month: '2026-03' }],
      [api.personal.month, { month: '2026-04' }],
      [api.categories.list, {}],
      [api.family.list, {}],
    ]
    const guess = await loaded(alice, queries)
    const args = {
      ...dinner,
      currency: 'EUR' as const,
      customCategoryId,
      familyMemberId: memberId,
      paymentMethod: 'upi' as const,
    }
    addPersonalExpense(guess.store, args)
    await alice.mutation(api.personal.add, args)
    const saved = await loaded(alice, queries)

    for (const i of [0, 1, 2, 3]) expect(rowsOf(guess.get(i))).toEqual(rowsOf(saved.get(i)))
    expect(guess.get(0).items).toHaveLength(4)
    expect(guess.get(0).items.filter((e) => isPending(e.id as string))).toHaveLength(1)
    expect(guess.get(3).items).toHaveLength(0)
  })

  test('an expense with a friend looks like the saved one, however it is split', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const friendId = await alice.mutation(api.friends.create, { name: 'Bob' })
    const queries: Queries = [
      [api.friends.entries, { friendId, ...list() }],
      [api.friends.entries, { friendId, ...list({ paidBy: 'friend' }) }],
      [api.expenses.month, month()],
      [api.friends.list, {}],
    ]
    for (const how of [
      { paidBy: 'me' as const, split: 'equal' as const },
      { paidBy: 'friend' as const, split: 'full' as const },
      { paidBy: 'friend' as const, split: 'exact' as const, owedCents: 300 },
    ]) {
      const guess = await loaded(alice, queries)
      const args = { friendId, ...dinner, ...how, currency: 'EUR' as const }
      addFriendExpense(guess.store, args)
      await alice.mutation(api.friends.addExpense, args)
      const saved = await loaded(alice, queries)
      for (const i of [0, 1, 2]) expect(rowsOf(guess.get(i))).toEqual(rowsOf(saved.get(i)))
    }
  })

  test('a group expense looks like the saved one, however it is split', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const groupId = await alice.mutation(api.groups.create, {
      name: 'Trip',
      currency: 'EUR',
      members: ['Bob', 'Cleo'],
    })
    const group = (await alice.query(api.groups.get, { groupId }))!
    const [me, bob, cleo] = group.members.map((m) => m.id)
    const queries: Queries = [
      [api.groups.expenses, { groupId, ...list() }],
      [api.groups.expenses, { groupId, ...list({ sort: 'amount', order: 'asc' }) }],
      [api.groups.expenses, { groupId, ...list({ paidBy: bob }) }],
      [api.groups.expenses, { groupId, ...list({ category: 'transport' }) }],
      [api.expenses.month, month()],
      [api.expenses.month, month({ order: 'asc', limit: 3 })],
      [api.expenses.month, month({ sort: 'amount', source: 'group' })],
      [api.groups.get, { groupId }],
    ]
    const everyone = [me, bob, cleo]
    for (const [i, how] of [
      { paidBy: me, splitAmong: everyone },
      { paidBy: bob, splitAmong: [me, bob] },
      {
        paidBy: me,
        splitAmong: everyone,
        split: { mode: 'percent' as const, inputs: { [me]: 5000, [bob]: 2500, [cleo]: 2500 } },
      },
      {
        paidBy: cleo,
        splitAmong: everyone,
        split: { mode: 'shares' as const, inputs: { [me]: 2, [cleo]: 1 } },
      },
      {
        paidBy: me,
        splitAmong: everyone,
        split: {
          mode: 'items' as const,
          items: [
            { name: 'Pasta', amountCents: 700, memberIds: [me, bob] },
            { name: 'Soup', amountCents: 200, memberIds: [cleo] },
          ],
          extraCents: 104,
        },
      },
    ].entries()) {
      const guess = await loaded(alice, queries)
      const args = { groupId, ...dinner, ...how, amountCents: 1000 + i }
      addGroupExpense(guess.store, args)
      await alice.mutation(api.groups.addExpense, args)
      const saved = await loaded(alice, queries)
      for (const q of [0, 1, 2, 3, 4, 5, 6]) expect(rowsOf(guess.get(q))).toEqual(rowsOf(saved.get(q)))
    }
  })

  test('an expense on a credit card is on its bill, and on no other', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const card = { statementDay: 20, dueDay: 5, currency: 'EUR' as const }
    const creditCardId = await alice.mutation(api.creditCards.create, { ...card, name: 'Regalia' })
    const otherCard = await alice.mutation(api.creditCards.create, { ...card, name: 'Amex' })
    const friendId = await alice.mutation(api.friends.create, { name: 'Bob' })
    const groupId = await alice.mutation(api.groups.create, {
      name: 'Trip',
      currency: 'EUR',
      members: ['Cleo'],
    })
    const everyone = (await alice.query(api.groups.get, { groupId }))!.members.map((m) => m.id)
    const today = '2026-03-15'
    const queries: Queries = [
      [api.creditCards.statement, { cardId: creditCardId, today, offset: 0 }],
      [api.creditCards.statement, { cardId: creditCardId, today, offset: -1 }],
      [api.creditCards.statement, { cardId: otherCard, today, offset: 0 }],
      [api.friends.list, {}],
      [api.groups.get, { groupId }],
    ]
    const common = { ...dinner, creditCardId, paymentMethod: 'card' as const }
    // The bill's first and last days, the day before and the day after.
    for (const [date, on] of [
      ['2026-02-20', 1],
      ['2026-02-21', 0],
      ['2026-03-20', 0],
      ['2026-03-21', null],
    ] as const) {
      const before = await loaded(alice, queries)
      const guess = await loaded(alice, queries)
      const personal = { ...common, date, currency: 'EUR' as const }
      const friend = { ...personal, friendId, paidBy: 'me' as const, split: 'equal' as const }
      const group = { ...common, date, groupId, paidBy: everyone[0], splitAmong: everyone }
      addPersonalExpense(guess.store, personal)
      await alice.mutation(api.personal.add, personal)
      addFriendExpense(guess.store, friend)
      await alice.mutation(api.friends.addExpense, friend)
      addGroupExpense(guess.store, group)
      await alice.mutation(api.groups.addExpense, group)
      const saved = await loaded(alice, queries)
      for (const q of [0, 1, 2]) {
        expect(rowsOf(guess.get(q))).toEqual(rowsOf(saved.get(q)))
        expect(guess.get(q).items.length - before.get(q).items.length).toBe(q === on ? 3 : 0)
      }
    }
  })

  test('an expense paid from a bank account says so', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const bankAccountId = await alice.mutation(api.banks.create, { name: 'N26', currency: 'EUR', balanceCents: 0 })
    const friendId = await alice.mutation(api.friends.create, { name: 'Bob' })
    const groupId = await alice.mutation(api.groups.create, { name: 'Trip', currency: 'EUR', members: ['Cleo'] })
    const everyone = (await alice.query(api.groups.get, { groupId }))!.members.map((m) => m.id)
    const queries: Queries = [
      [api.personal.month, { month: '2026-03' }],
      [api.friends.entries, { friendId, ...list() }],
      [api.groups.expenses, { groupId, ...list() }],
      [api.expenses.month, month()],
      [api.friends.list, {}],
      [api.groups.get, { groupId }],
    ]
    const guess = await loaded(alice, queries)
    const personal = { ...dinner, date: '2026-03-15', bankAccountId, currency: 'EUR' as const }
    const friend = { ...personal, friendId, paidBy: 'me' as const, split: 'equal' as const }
    const { currency: _, ...rest } = personal
    const group = { ...rest, groupId, paidBy: everyone[0], splitAmong: everyone }
    addPersonalExpense(guess.store, personal)
    await alice.mutation(api.personal.add, personal)
    addFriendExpense(guess.store, friend)
    await alice.mutation(api.friends.addExpense, friend)
    addGroupExpense(guess.store, group)
    await alice.mutation(api.groups.addExpense, group)
    const saved = await loaded(alice, queries)
    for (const q of [0, 1, 2, 3]) expect(rowsOf(guess.get(q))).toEqual(rowsOf(saved.get(q)))
    expect(rowsOf(saved.get(0))).toMatchObject([{ paymentMethod: 'upi', bankAccountId }])
  })

  test('nothing is guessed about a group that isn’t loaded', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const groupId = await alice.mutation(api.groups.create, {
      name: 'Trip',
      currency: 'EUR',
      members: ['Bob'],
    })
    const guess = await loaded(alice, [[api.groups.expenses, { groupId, ...list() }]])
    addGroupExpense(guess.store, {
      groupId: groupId as Id<'groups'>,
      ...dinner,
      paidBy: 'x',
      splitAmong: ['x'],
    })
    expect(guess.get(0).items).toEqual([])
  })

  test('a list keeps its order and its length', () => {
    const row = (date: string, amountCents = 1) => ({ date, amountCents })
    const items = [row('2026-03-20'), row('2026-03-10'), row('2026-03-01')]
    const down = { sort: 'date', order: 'desc', limit: 3 } as const

    // The one that no longer fits goes behind "Show more".
    expect(place({ items, hasMore: false }, row('2026-03-10', 9), down)).toEqual({
      items: [items[0], row('2026-03-10', 9), items[1]],
      hasMore: true,
    })
    // Older than everything shown, with more below: not on this page.
    expect(place({ items, hasMore: true }, row('2026-02-01'), { ...down, limit: 50 })).toBeNull()
    expect(place({ items, hasMore: false }, row('2026-02-01'), down)).toBeNull()
    expect(place({ items: [], hasMore: false }, row('2026-02-01'), down)?.items).toHaveLength(1)
  })
})
