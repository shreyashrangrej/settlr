import { describe, expect, test } from 'vitest'

import { api } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { highlightParts, matchesAll, searchWords as words } from '@settlr/shared/search'
import { as, setup, type Backend } from './test.setup'

const base = { currency: 'INR' as const, category: 'transport' as const }

// Alice has a friend Rohan, a group with Rohan in it, and an expense of
// each kind; Mallory has her own "Taxi" that Alice must never see.
async function world(t: Backend) {
  const alice = as(t, 'Alice')
  const rohanId = await alice.mutation(api.friends.create, { name: 'Rohan Mehta' })
  const groupId = await alice.mutation(api.groups.create, {
    name: 'Goa Trip',
    currency: 'INR',
    members: ['Rohan', 'Priya'],
  })
  await alice.mutation(api.personal.add, {
    ...base,
    description: 'Airport taxi',
    amountCents: 115_000,
    date: '2026-11-12',
  })
  await alice.mutation(api.friends.addExpense, {
    friendId: rohanId,
    ...base,
    description: 'Taxi home',
    amountCents: 48_000,
    date: '2026-11-19',
    paidBy: 'me',
    split: 'equal',
  })
  await alice.mutation(api.groups.addExpense, {
    groupId,
    category: 'transport',
    description: 'Taxi',
    amountCents: 75_000,
    paidBy: 'm3',
    splitAmong: ['m1', 'm2', 'm3'],
    date: '2026-11-26',
  })
  await alice.mutation(api.groups.addExpense, {
    groupId,
    category: 'food',
    description: 'Dinner at the shack',
    amountCents: 2_400_00,
    paidBy: 'm1',
    splitAmong: ['m1', 'm2'],
    date: '2026-11-20',
  })
  const mallory = as(t, 'Mallory')
  await mallory.mutation(api.personal.add, {
    ...base,
    description: 'Taxi to Rohan',
    amountCents: 100,
    date: '2026-11-30',
  })
  await mallory.mutation(api.friends.create, { name: 'Rohan Secret' })
  await mallory.mutation(api.groups.create, {
    name: 'Rohan fan club',
    currency: 'INR',
    members: ['Rohan'],
  })
  return { alice, mallory, rohanId, groupId }
}

describe('matching', () => {
  test('words split on anything that isn’t a letter or digit', () => {
    expect(words('Rohan’s  birthday-movie #2')).toEqual(['rohan', 's', 'birthday', 'movie', '2'])
  })

  test('every typed word must start a word, in any order', () => {
    expect(matchesAll(['ta', 'ho'], 'Taxi home')).toBe(true)
    expect(matchesAll(['home', 'taxi'], 'Taxi home')).toBe(true)
    expect(matchesAll(['axi'], 'Taxi home')).toBe(false)
    expect(matchesAll(['taxi', 'office'], 'Taxi home')).toBe(false)
    expect(matchesAll([], 'Taxi home')).toBe(false)
  })

  test('highlighting marks the start of each word a typed word begins', () => {
    expect(highlightParts('Airport taxi', 'tax')).toEqual([
      { text: 'Airport ', match: false },
      { text: 'tax', match: true },
      { text: 'i', match: false },
    ])
    expect(highlightParts('Rohan’s birthday', 'birth rohan')).toEqual([
      { text: 'Rohan', match: true },
      { text: '’s ', match: false },
      { text: 'birth', match: true },
      { text: 'day', match: false },
    ])
    expect(highlightParts('Dinner', 'taxi')).toEqual([{ text: 'Dinner', match: false }])
    expect(highlightParts('Dinner', '')).toEqual([{ text: 'Dinner', match: false }])
  })
})

describe('universal search', () => {
  test('finds expenses from every source, newest first, with your share', async () => {
    const t = setup()
    const { alice, rohanId, groupId } = await world(t)
    const { expenses, moreExpenses } = await alice.query(api.search.everything, { q: 'taxi' })
    expect(expenses.map((e) => [e.source, e.description, e.date])).toEqual([
      ['group', 'Taxi', '2026-11-26'],
      ['friend', 'Taxi home', '2026-11-19'],
      ['personal', 'Airport taxi', '2026-11-12'],
    ])
    expect(expenses[0]).toMatchObject({
      amountCents: 75_000,
      shareCents: 25_000,
      paidBy: 'Priya',
      where: { id: groupId, name: 'Goa Trip' },
      currency: 'INR',
    })
    expect(expenses[1]).toMatchObject({
      shareCents: 24_000,
      paidBy: 'You',
      where: { id: rohanId, name: 'Rohan Mehta' },
    })
    expect(expenses[2]).toMatchObject({ shareCents: 115_000, where: null })
    expect(moreExpenses).toBe(false)
  })

  test('a prefix of the last word matches while you type', async () => {
    const t = setup()
    const { alice } = await world(t)
    const { expenses } = await alice.query(api.search.everything, { q: 'tax' })
    expect(expenses).toHaveLength(3)
  })

  test('every word has to match, not just one', async () => {
    const t = setup()
    const { alice } = await world(t)
    const { expenses } = await alice.query(api.search.everything, { q: 'taxi home' })
    expect(expenses.map((e) => e.description)).toEqual(['Taxi home'])
  })

  test('friends by name, and groups by name or a member’s name', async () => {
    const t = setup()
    const { alice, rohanId, groupId } = await world(t)
    const result = await alice.query(api.search.everything, { q: 'rohan' })
    expect(result.friends).toMatchObject([{ id: rohanId, name: 'Rohan Mehta', balances: { INR: 24_000 } }])
    expect(result.groups).toMatchObject([
      { id: groupId, name: 'Goa Trip', matchedMember: 'Rohan', memberCount: 3, myNetCents: 2_400_00 - 1_200_00 - 25_000 },
    ])
    expect(result.expenses).toEqual([])

    const byName = await alice.query(api.search.everything, { q: 'goa' })
    expect(byName.groups).toMatchObject([{ name: 'Goa Trip', matchedMember: null }])
  })

  test('`limit` caps each kind and says there were more expenses', async () => {
    const t = setup()
    const { alice } = await world(t)
    const result = await alice.query(api.search.everything, { q: 'taxi', limit: 2 })
    expect(result.expenses.map((e) => e.description)).toEqual(['Taxi', 'Taxi home'])
    expect(result.moreExpenses).toBe(true)
  })

  test('a blank query, or one that is only punctuation, finds nothing', async () => {
    const t = setup()
    const { alice } = await world(t)
    for (const q of ['', '   ', '!?']) {
      expect(await alice.query(api.search.everything, { q })).toMatchObject({
        friends: [],
        groups: [],
        expenses: [],
      })
    }
  })

  test('someone else’s friends, groups and expenses never show up', async () => {
    const t = setup()
    const { alice, mallory } = await world(t)
    const result = await alice.query(api.search.everything, { q: 'rohan' })
    expect(result.friends.map((f) => f.name)).toEqual(['Rohan Mehta'])
    expect(result.groups.map((g) => g.name)).toEqual(['Goa Trip'])
    const taxis = await alice.query(api.search.everything, { q: 'taxi' })
    expect(taxis.expenses.map((e) => e.description)).not.toContain('Taxi to Rohan')

    const theirs = await mallory.query(api.search.everything, { q: 'taxi' })
    expect(theirs.expenses.map((e) => e.description)).toEqual(['Taxi to Rohan'])
  })

  test('a group joined by its link is searched from then on', async () => {
    const t = setup()
    const { alice, groupId } = await world(t)
    const token = await alice.mutation(api.groups.setLink, { groupId, link: 'invite', enabled: true })
    const bob = as(t, 'Bob')
    expect((await bob.query(api.search.everything, { q: 'taxi' })).expenses).toEqual([])
    await bob.mutation(api.groups.join, { token: token!, memberId: 'm2' })
    // Bob is Rohan now (m2): his share of the Taxi, which Priya paid.
    expect((await bob.query(api.search.everything, { q: 'taxi' })).expenses).toMatchObject([
      { description: 'Taxi', shareCents: 25_000, paidBy: 'Priya' },
    ])
  })

  test('deleted expenses and settle-up payments aren’t found', async () => {
    const t = setup()
    const { alice, rohanId } = await world(t)
    await alice.mutation(api.friends.addPayment, {
      friendId: rohanId,
      amountCents: 24_000,
      currency: 'INR',
      paidBy: 'friend',
      note: 'Taxi money',
      date: '2026-11-21',
    })
    const before = await alice.query(api.search.everything, { q: 'taxi' })
    const personal = before.expenses.find((e) => e.source === 'personal')!
    await alice.mutation(api.personal.remove, { expenseId: personal.id as Id<'personalExpenses'> })
    const after = await alice.query(api.search.everything, { q: 'taxi' })
    expect(after.expenses.map((e) => e.description)).toEqual(['Taxi', 'Taxi home'])
  })
})
