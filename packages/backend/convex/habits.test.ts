import { describe, expect, test } from 'vitest'

import { api } from './_generated/api'
import { as, givePro, setup, today } from './test.setup'

const personal = (description: string, category: 'food' | 'transport' = 'food') => ({
  description,
  amountCents: 25_000,
  currency: 'INR' as const,
  category,
  date: today(),
})

describe('remembering what you usually do', () => {
  test('a personal expense is offered back as you type', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    await alice.mutation(api.personal.add, personal('Swiggy'))
    expect(await alice.query(api.habits.suggest, { target: 'personal', q: 'swi' })).toEqual([
      {
        description: 'Swiggy',
        category: 'food',
        customCategory: null,
        here: true,
        paidBy: null,
        split: null,
        splitAmong: null,
        count: 1,
      },
    ])
    // Too short to guess.
    expect(await alice.query(api.habits.suggest, { target: 'personal', q: 's' })).toEqual([])
  })

  test('a group expense remembers who paid and who it was split between', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const groupId = await alice.mutation(api.groups.create, {
      name: 'Flat 302',
      currency: 'INR',
      members: ['Bob', 'Cara'],
    })
    await alice.mutation(api.groups.addExpense, {
      groupId,
      description: 'Groceries',
      amountCents: 80_000,
      paidBy: 'm2',
      splitAmong: ['m1', 'm2'],
      category: 'groceries',
      date: today(),
    })
    const target = `group:${groupId}`
    expect(await alice.query(api.habits.suggest, { target, q: 'groc' })).toMatchObject([
      { description: 'Groceries', category: 'groceries', here: true, paidBy: 'm2', splitAmong: ['m1', 'm2'] },
    ])
    // Elsewhere, only the category comes along.
    expect(await alice.query(api.habits.suggest, { target: 'personal', q: 'groc' })).toMatchObject([
      { description: 'Groceries', category: 'groceries', here: false, paidBy: null, splitAmong: null },
    ])
  })

  test('a friend expense remembers who paid and an equal or full split', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const friendId = await alice.mutation(api.friends.create, { name: 'Sam' })
    const add = (split: 'equal' | 'full' | 'exact') =>
      alice.mutation(api.friends.addExpense, {
        friendId,
        description: 'Uber',
        amountCents: 1_000,
        currency: 'INR',
        category: 'transport',
        paidBy: 'friend',
        split,
        owedCents: split === 'exact' ? 300 : undefined,
        date: today(),
      })
    await add('full')
    expect(await alice.query(api.habits.suggest, { target: `friend:${friendId}`, q: 'ub' })).toMatchObject([
      { paidBy: 'friend', split: 'full', count: 1 },
    ])
    // An exact split isn't remembered, so the form doesn't guess an amount.
    await add('exact')
    expect(await alice.query(api.habits.suggest, { target: `friend:${friendId}`, q: 'ub' })).toMatchObject([
      { paidBy: 'friend', split: null, count: 2 },
    ])
  })

  test('the same place comes first, then the most used, one per description', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    await alice.mutation(api.personal.add, personal('Chai'))
    await alice.mutation(api.personal.add, personal('Chai point'))
    await alice.mutation(api.personal.add, personal('Chai point'))
    await alice.mutation(api.personal.add, personal('chai  POINT'))
    const friendId = await alice.mutation(api.friends.create, { name: 'Sam' })
    await alice.mutation(api.friends.addExpense, {
      friendId,
      description: 'Chai',
      amountCents: 1_000,
      currency: 'INR',
      category: 'food',
      paidBy: 'me',
      split: 'equal',
      date: today(),
    })
    const suggestions = await alice.query(api.habits.suggest, { target: 'personal', q: 'chai' })
    expect(suggestions.map((s) => [s.description, s.here, s.count])).toEqual([
      ['chai  POINT', true, 3],
      ['Chai', true, 1],
    ])
  })

  test('your own categories come along, and a deleted one is dropped', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    await givePro(t, 'Alice')
    const categoryId = await alice.mutation(api.categories.create, { name: 'Coffee', icon: 'coffee', hue: 'orange' })
    await alice.mutation(api.personal.add, { ...personal('Blue Tokai'), category: 'other', customCategoryId: categoryId })
    expect(await alice.query(api.habits.suggest, { target: 'personal', q: 'blue' })).toMatchObject([
      { category: 'other', customCategory: { id: categoryId, name: 'Coffee' } },
    ])
    await alice.mutation(api.categories.remove, { categoryId })
    expect(await alice.query(api.habits.suggest, { target: 'personal', q: 'blue' })).toMatchObject([
      { customCategory: null },
    ])
  })

  test('nobody else sees your habits', async () => {
    const t = setup()
    await as(t, 'Alice').mutation(api.personal.add, personal('Swiggy'))
    expect(await as(t, 'Bob').query(api.habits.suggest, { target: 'personal', q: 'swiggy' })).toEqual([])
  })
})
