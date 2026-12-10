import { expect, test } from 'vitest'

import { api } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { as, setup, today } from './test.setup'

test('an export over the row cap says it was cut short', async () => {
  const t = setup()
  await t.run(async (ctx) => {
    for (let i = 0; i <= 5000; i++) {
      await ctx.db.insert('personalExpenses', {
        userId: 'test|alice',
        description: `Tea ${i}`,
        amountCents: 100,
        currency: 'INR',
        category: 'food',
        date: today(),
      })
    }
  })
  const result = await as(t, 'Alice').query(api.exports.range, { from: today(), to: today() })
  expect(result.rows).toHaveLength(5000)
  expect(result.truncated).toBe(true)
})

test('multi-group exports batch across >8 groups and stop at the row cap', async () => {
  const t = setup()
  const alice = as(t, 'Alice')
  const date = today()
  const groupIds: Array<Id<'groups'>> = []
  for (let i = 0; i < 10; i++) {
    const id = await alice.mutation(api.groups.create, {
      name: `Group ${i}`,
      currency: 'USD',
      members: ['Bob'],
    })
    groupIds.push(id)
    await alice.mutation(api.groups.addExpense, {
      groupId: id,
      description: `Lunch ${i}`,
      amountCents: 1000,
      paidBy: 'm1',
      splitAmong: ['m1', 'm2'],
      category: 'food',
      date,
    })
  }
  const small = await alice.query(api.exports.range, { from: date, to: date })
  expect(small.rows).toHaveLength(10)
  expect(small.truncated).toBe(false)

  // Push the first group past the 5,000-row cap and confirm truncation stops cleanly.
  await t.run(async (ctx) => {
    for (let i = 0; i < 5000; i++) {
      await ctx.db.insert('groupExpenses', {
        groupId: groupIds[0],
        description: `Bulk ${i}`,
        amountCents: 100,
        paidBy: 'm1',
        splitAmong: ['m1', 'm2'],
        category: 'food',
        date,
      })
    }
  })
  const big = await alice.query(api.exports.range, { from: date, to: date })
  expect(big.rows).toHaveLength(5000)
  expect(big.truncated).toBe(true)
})
