import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { MAX_CUSTOM_CATEGORIES } from '@settlr/shared/schemas'
import { api, internal } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { as, givePro, setup, today, type Backend } from './test.setup'

// Your own categories are Pro; Alice and Bob have it here.
async function setupPro() {
  const t = setup()
  await givePro(t, 'Alice')
  await givePro(t, 'Bob')
  return t
}

// Your own categories: made, renamed and deleted by you only; an expense in
// one keeps the built-in 'other' plus a copy that follows renames and goes
// when the category does.

const gym = { name: 'Gym', icon: 'dumbbell', hue: 'green' }
const pets = { name: 'Pets', icon: 'paw-print', hue: 'amber' }

const personal = (overrides: Record<string, unknown> = {}) => ({
  description: 'Dog food',
  amountCents: 2000,
  currency: 'INR' as const,
  category: 'groceries' as const,
  date: today(),
  ...overrides,
})

const groupExpense = (overrides: Record<string, unknown> = {}) => ({
  description: 'Vet',
  amountCents: 9000,
  paidBy: 'm1',
  splitAmong: ['m1', 'm2', 'm3'],
  category: 'other' as const,
  date: today(),
  ...overrides,
})

// Renames and deletes update the copies in scheduled mutations.
async function settle(t: Backend) {
  await t.finishAllScheduledFunctions(vi.runAllTimers)
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('making categories', () => {
  test('need Pro to make, but renaming and deleting stay free after a downgrade', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    await expect(alice.mutation(api.categories.create, gym)).rejects.toThrow('Settlr Pro')
    await givePro(t, 'Alice')
    const categoryId = await alice.mutation(api.categories.create, gym)
    await t.mutation(internal.billing.grant, { userId: 'test|alice', on: false })
    await expect(alice.mutation(api.categories.create, pets)).rejects.toThrow('Settlr Pro')
    await alice.mutation(api.categories.update, { categoryId, ...gym, name: 'Fitness' })
    expect((await alice.query(api.categories.list, {})).map((c) => c.name)).toEqual(['Fitness'])
    await alice.mutation(api.categories.remove, { categoryId })
  })

  test('list shows only yours, by name', async () => {
    const t = await setupPro()
    const alice = as(t, 'Alice')
    await alice.mutation(api.categories.create, pets)
    await alice.mutation(api.categories.create, { ...gym })
    await as(t, 'Bob').mutation(api.categories.create, { ...gym, name: 'Bob’s' })

    const list = await alice.query(api.categories.list, {})
    expect(list.map((c) => c.name)).toEqual(['Gym', 'Pets'])
    expect(list[1]).toMatchObject({ icon: 'paw-print', hue: 'amber' })
  })

  test('bad names, icons and colours are refused', async () => {
    const t = await setupPro()
    const alice = as(t, 'Alice')
    await alice.mutation(api.categories.create, pets)
    await expect(alice.mutation(api.categories.create, { ...pets, name: ' pets ' })).rejects.toThrow(
      'already have a category called pets',
    )
    // A built-in category's name, in any case.
    await expect(alice.mutation(api.categories.create, { ...pets, name: 'FOOD' })).rejects.toThrow(
      'built-in category',
    )
    await expect(alice.mutation(api.categories.create, { ...pets, name: '   ' })).rejects.toThrow(
      'can’t be empty',
    )
    await expect(
      alice.mutation(api.categories.create, { ...pets, name: 'x'.repeat(31) }),
    ).rejects.toThrow('at most 30')
    await expect(
      alice.mutation(api.categories.create, { ...pets, name: 'Cats', icon: 'skull' }),
    ).rejects.toThrow('icon')
    await expect(
      alice.mutation(api.categories.create, { ...pets, name: 'Cats', hue: 'pink' }),
    ).rejects.toThrow('colour')
    // Renaming to its own name (another case) is fine.
    const [own] = await alice.query(api.categories.list, {})
    await alice.mutation(api.categories.update, { categoryId: own.id, ...pets, name: 'PETS' })
  })

  test('there’s a cap on how many you can have', async () => {
    const t = await setupPro()
    const alice = as(t, 'Alice')
    for (let i = 0; i < MAX_CUSTOM_CATEGORIES; i++) {
      await alice.mutation(api.categories.create, { ...pets, name: `Category ${i}` })
    }
    await expect(
      alice.mutation(api.categories.create, { ...pets, name: 'One more' }),
    ).rejects.toThrow(`up to ${MAX_CUSTOM_CATEGORIES}`)
  })

  test('someone else can’t change, delete or use yours', async () => {
    const t = await setupPro()
    const categoryId = await as(t, 'Alice').mutation(api.categories.create, pets)
    const bob = as(t, 'Bob')
    await expect(
      bob.mutation(api.categories.update, { categoryId, ...pets, name: 'Mine' }),
    ).rejects.toThrow('doesn’t exist')
    await expect(bob.mutation(api.categories.remove, { categoryId })).rejects.toThrow(
      'doesn’t exist',
    )
    await expect(
      bob.mutation(api.personal.add, personal({ customCategoryId: categoryId })),
    ).rejects.toThrow('doesn’t exist')
    await bob.mutation(api.budgets.set, { currency: 'INR', amountCents: 100_000 })
    await expect(
      bob.mutation(api.budgets.setCategory, { currency: 'INR', category: categoryId, amountCents: 500 }),
    ).rejects.toThrow('doesn’t exist')
  })
})

describe('expenses in your categories', () => {
  test('an expense keeps “other” plus a copy, and totals group by the category', async () => {
    const t = await setupPro()
    const alice = as(t, 'Alice')
    const petsId = await alice.mutation(api.categories.create, pets)
    await alice.mutation(api.personal.add, personal({ customCategoryId: petsId }))
    await alice.mutation(api.personal.add, personal({ amountCents: 1000, customCategoryId: petsId }))
    await alice.mutation(api.personal.add, personal({ description: 'Bread', amountCents: 300 }))

    const month = await alice.query(api.personal.month, { month: today().slice(0, 7) })
    const dogFood = month.items.find((e) => e.amountCents === 2000)!
    expect(dogFood.category).toBe('other')
    expect(dogFood.customCategory).toEqual({ id: petsId, name: 'Pets', icon: 'paw-print', hue: 'amber' })
    expect(month.byCategory.map((r) => [r.key, r.cents])).toEqual([
      [petsId, 3000],
      ['groceries', 300],
    ])

    const spending = await alice.query(api.budgets.monthSpending, { month: today().slice(0, 7) })
    expect(spending[0].byCategory).toEqual({ [petsId]: 3000, groceries: 300 })
    expect(spending[0].customCategories[petsId]).toMatchObject({ name: 'Pets' })

    // The Expenses page filters by it.
    const filtered = await alice.query(api.expenses.month, {
      month: today().slice(0, 7),
      q: '',
      category: petsId,
      source: 'all',
      sort: 'amount',
      order: 'desc',
      limit: 50,
    })
    expect(filtered.items.map((e) => e.amountCents)).toEqual([2000, 1000])
  })

  test('an older app editing it keeps the category unless another one is picked', async () => {
    const t = await setupPro()
    const alice = as(t, 'Alice')
    const petsId = await alice.mutation(api.categories.create, pets)
    const expenseId = await alice.mutation(api.personal.add, personal({ customCategoryId: petsId }))
    const update = (fields: Record<string, unknown>) =>
      alice.mutation(api.personal.update, {
        expenseId,
        ...personal(),
        receiptId: null,
        ...fields,
      })
    const current = () => alice.query(api.personal.expense, { id: expenseId })

    // It shows as 'other' there, and sends that back without customCategoryId.
    await update({ category: 'other', description: 'Kibble' })
    expect(await current()).toMatchObject({ description: 'Kibble', customCategory: { id: petsId } })
    await update({ category: 'food' })
    expect(await current()).toMatchObject({ category: 'food', customCategory: null })
    // A current client clears it with null.
    await update({ customCategoryId: petsId })
    await update({ category: 'health', customCategoryId: null })
    expect(await current()).toMatchObject({ category: 'health', customCategory: null })
  })

  test('renaming updates every copy, deleting moves them back to “other”', async () => {
    const t = await setupPro()
    const alice = as(t, 'Alice')
    const petsId = await alice.mutation(api.categories.create, pets)
    const expenseId = await alice.mutation(api.personal.add, personal({ customCategoryId: petsId }))
    const groupId = await alice.mutation(api.groups.create, {
      name: 'Flat',
      currency: 'INR',
      members: ['Bob', 'Cara'],
    })
    await alice.mutation(api.groups.addExpense, { groupId, ...groupExpense({ customCategoryId: petsId }) })
    const friendId = await alice.mutation(api.friends.create, { name: 'Sam' })
    await alice.mutation(api.friends.addExpense, {
      friendId,
      ...personal({ customCategoryId: petsId }),
      paidBy: 'me',
      split: 'equal',
    })
    await alice.mutation(api.recurring.create, {
      kind: 'personal',
      description: 'Insurance',
      amountCents: 500,
      currency: 'INR',
      category: 'other',
      customCategoryId: petsId,
      frequency: 'monthly',
      startDate: '2099-01-01',
    })
    await alice.mutation(api.budgets.set, { currency: 'INR', amountCents: 100_000 })
    await alice.mutation(api.budgets.setCategory, {
      currency: 'INR',
      category: petsId,
      amountCents: 5000,
    })

    await alice.mutation(api.categories.update, { categoryId: petsId, ...pets, name: 'Dogs', hue: 'teal' })
    await settle(t)
    const renamed = { id: petsId, name: 'Dogs', icon: 'paw-print', hue: 'teal' }
    expect((await alice.query(api.personal.expense, { id: expenseId }))!.customCategory).toEqual(renamed)
    const groupList = await alice.query(api.groups.expenses, {
      groupId,
      q: '',
      category: petsId,
      paidBy: '',
      sort: 'date',
      order: 'desc',
      limit: 20,
    })
    expect(groupList.items.map((e) => e.customCategory)).toEqual([renamed])
    const ledger = await alice.query(api.friends.entries, {
      friendId,
      q: '',
      category: petsId,
      paidBy: '',
      sort: 'date',
      order: 'desc',
      limit: 20,
    })
    expect(ledger.items).toHaveLength(1)
    expect(ledger.items[0]).toMatchObject({ customCategory: renamed })
    expect((await alice.query(api.recurring.list, {}))[0].customCategory).toEqual(renamed)

    await alice.mutation(api.categories.remove, { categoryId: petsId })
    await settle(t)
    expect(await alice.query(api.personal.expense, { id: expenseId })).toMatchObject({
      category: 'other',
      customCategory: null,
    })
    const after = await alice.query(api.groups.expenses, {
      groupId,
      q: '',
      category: 'other',
      paidBy: '',
      sort: 'date',
      order: 'desc',
      limit: 20,
    })
    expect(after.items.map((e) => e.customCategory)).toEqual([null])
    expect((await alice.query(api.recurring.list, {}))[0].customCategory).toBeNull()
    expect((await alice.query(api.budgets.list, {}))[0].byCategory).toEqual({})
    expect(await alice.query(api.categories.list, {})).toEqual([])
  })

  test('group members see it, and can edit the expense without losing it', async () => {
    const t = await setupPro()
    const alice = as(t, 'Alice')
    const petsId = await alice.mutation(api.categories.create, pets)
    const groupId = await alice.mutation(api.groups.create, {
      name: 'Flat',
      currency: 'INR',
      members: ['Bob', 'Cara'],
    })
    const expenseId = await alice.mutation(api.groups.addExpense, {
      groupId,
      ...groupExpense({ customCategoryId: petsId }),
    })
    const token = await alice.mutation(api.groups.setLink, { groupId, link: 'invite', enabled: true })
    const bob = as(t, 'Bob')
    await bob.mutation(api.groups.join, { token: token!, memberId: 'm2' })

    const seen = await bob.query(api.groups.expense, { groupId, expenseId })
    expect(seen!.customCategory).toMatchObject({ name: 'Pets' })
    // Bob's edit sends the category the expense already has.
    await bob.mutation(api.groups.updateExpense, {
      expenseId: expenseId as Id<'groupExpenses'>,
      ...groupExpense({ amountCents: 6000, customCategoryId: petsId }),
      receiptId: null,
    })
    expect(await bob.query(api.groups.expense, { groupId, expenseId })).toMatchObject({
      amountCents: 6000,
      customCategory: { id: petsId, name: 'Pets' },
    })
    // But he can't file a new one under Alice's category.
    await expect(
      bob.mutation(api.groups.addExpense, { groupId, ...groupExpense({ customCategoryId: petsId }) }),
    ).rejects.toThrow('doesn’t exist')
    // The group's own totals count it as 'other'.
    expect((await alice.query(api.groups.get, { groupId }))!.byCategory).toEqual([
      { category: 'other', cents: 6000 },
    ])
  })

  test('a restored expense gets the category as it is now', async () => {
    const t = await setupPro()
    const alice = as(t, 'Alice')
    const petsId = await alice.mutation(api.categories.create, pets)
    const gymId = await alice.mutation(api.categories.create, gym)
    const first = await alice.mutation(api.personal.add, personal({ customCategoryId: petsId }))
    const second = await alice.mutation(api.personal.add, personal({ customCategoryId: gymId }))
    const firstTrash = await alice.mutation(api.personal.remove, { expenseId: first })
    const secondTrash = await alice.mutation(api.personal.remove, { expenseId: second })

    await alice.mutation(api.categories.update, { categoryId: petsId, ...pets, name: 'Dogs' })
    await alice.mutation(api.categories.remove, { categoryId: gymId })
    await settle(t)
    await alice.mutation(api.trash.restore, { trashId: firstTrash })
    await alice.mutation(api.trash.restore, { trashId: secondTrash })

    const month = await alice.query(api.personal.month, { month: today().slice(0, 7) })
    expect(month.items.map((e) => e.customCategory?.name ?? e.category).sort()).toEqual([
      'Dogs',
      'other',
    ])
  })

  test('the new built-in categories work like the old ones', async () => {
    const t = await setupPro()
    const alice = as(t, 'Alice')
    for (const category of ['rent', 'subscriptions', 'shopping', 'health', 'education', 'gifts'] as const) {
      await alice.mutation(api.personal.add, personal({ category, description: category }))
    }
    const month = await alice.query(api.personal.month, { month: today().slice(0, 7) })
    expect(month.byCategory.map((r) => r.key).sort()).toEqual(
      ['education', 'gifts', 'health', 'rent', 'shopping', 'subscriptions'],
    )
  })
})

describe('how soon renames and deletes show', () => {
  // The browser test of this used to fail when the background job ran late:
  // the list kept the old name after the category was renamed or deleted.
  test('a rename or delete shows straight away, without waiting for a background job', async () => {
    const t = await setupPro()
    const alice = as(t, 'Alice')
    const petsId = await alice.mutation(api.categories.create, pets)
    const expenseId = await alice.mutation(api.personal.add, personal({ customCategoryId: petsId }))

    await alice.mutation(api.categories.update, { categoryId: petsId, ...pets, name: 'Dogs' })
    expect((await alice.query(api.personal.expense, { id: expenseId }))!.customCategory).toMatchObject({
      name: 'Dogs',
    })

    await alice.mutation(api.categories.remove, { categoryId: petsId })
    expect(await alice.query(api.personal.expense, { id: expenseId })).toMatchObject({
      category: 'other',
      customCategory: null,
    })
  })

  test('more expenses than one pass covers still all follow, in the background', async () => {
    const t = await setupPro()
    const alice = as(t, 'Alice')
    const petsId = await alice.mutation(api.categories.create, pets)
    const snapshot = { id: petsId, ...pets }
    await t.run(async (ctx) => {
      for (let i = 0; i < 450; i++) {
        await ctx.db.insert('personalExpenses', {
          userId: 'test|alice',
          ...personal({ description: `Food ${i}` }),
          category: 'other',
          customCategory: snapshot,
        })
      }
    })
    await alice.mutation(api.categories.remove, { categoryId: petsId })
    await settle(t)
    const left = await t.run(
      async (ctx) =>
        (await ctx.db.query('personalExpenses').collect()).filter((e) => e.customCategory).length,
    )
    expect(left).toBe(0)
  })
})
