import { describe, expect, test, vi } from 'vitest'

import { api, internal } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { advance } from './recurring'
import { as, givePro, setup, today } from './test.setup'

describe('recurring expenses', () => {
  test('the next date keeps the day it was set up on where the month has it', () => {
    expect(advance('2026-01-31', 'monthly', 31)).toBe('2026-02-28')
    expect(advance('2026-02-28', 'monthly', 31)).toBe('2026-03-31')
    expect(advance('2028-01-31', 'monthly', 31)).toBe('2028-02-29')
    expect(advance('2026-12-15', 'monthly', 15)).toBe('2027-01-15')
    expect(advance('2028-02-29', 'yearly', 29)).toBe('2029-02-28')
    expect(advance('2026-12-29', 'weekly', 29)).toBe('2027-01-05')
  })

  test('the daily job catches up, moves the date on, and pauses a template whose group is gone', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const groupId = await alice.mutation(api.groups.create, {
      name: 'Flat',
      currency: 'USD',
      members: ['Bob'],
    })
    const twoWeeksAgo = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
    const template = {
      userId: 'test|alice',
      userName: 'Alice',
      description: 'Cleaner',
      amountCents: 4000,
      currency: 'USD' as const,
      category: 'utilities' as const,
      frequency: 'weekly' as const,
      anchorDay: 1,
      nextDate: twoWeeksAgo,
      paused: false,
    }
    const [personalId, groupRowId] = await t.run(async (ctx) => [
      await ctx.db.insert('recurring', { ...template, kind: 'personal' }),
      await ctx.db.insert('recurring', {
        ...template,
        kind: 'group',
        groupId,
        paidBy: 'm1',
        splitAmong: ['m1', 'm2'],
      }),
    ])

    await t.mutation(internal.recurring.processDue, {})
    // Two weeks ago, a week ago and today: three of each.
    const added = await t.run(async (ctx) => ({
      personal: (await ctx.db.query('personalExpenses').collect()).length,
      group: (await ctx.db.query('groupExpenses').collect()).length,
      next: (await ctx.db.get('recurring', personalId))!.nextDate,
    }))
    expect(added).toEqual({ personal: 3, group: 3, next: advance(today(), 'weekly', 1) })
    expect((await alice.query(api.groups.get, { groupId }))!.members[1].netCents).toBe(-6000)
    // An expense's own page says it repeats; one added by hand doesn't.
    const repeated = await t.run(async (ctx) => (await ctx.db.query('groupExpenses').first())!._id)
    expect(await alice.query(api.groups.expense, { groupId, expenseId: repeated })).toMatchObject({ recurring: true })
    const once = await alice.mutation(api.groups.addExpense, {
      groupId,
      description: 'Bulbs',
      amountCents: 1000,
      paidBy: 'm1',
      splitAmong: ['m1'],
      category: 'other',
      date: today(),
    })
    expect(await alice.query(api.groups.expense, { groupId, expenseId: once })).toMatchObject({ recurring: false })

    // Running it again adds nothing more.
    await t.mutation(internal.recurring.processDue, {})
    expect(await t.run(async (ctx) => (await ctx.db.query('personalExpenses').collect()).length)).toBe(3)

    await alice.mutation(api.groups.remove, { groupId })
    await t.run(async (ctx) => ctx.db.patch('recurring', groupRowId, { nextDate: today() }))
    await t.mutation(internal.recurring.processDue, {})
    expect(await t.run(async (ctx) => (await ctx.db.get('recurring', groupRowId))!.paused)).toBe(true)
  })
})

describe('editing a recurring expense', () => {
  const rent = {
    description: 'Rent',
    amountCents: 50_000,
    currency: 'USD' as const,
    category: 'utilities' as const,
    frequency: 'monthly' as const,
  }
  const setupPro = async () => {
    const t = setup()
    await givePro(t, 'Alice')
    return { t, alice: as(t, 'Alice') }
  }
  /** Runs the daily job as if the template were due today. */
  const addNext = async (t: ReturnType<typeof setup>, recurringId: Id<'recurring'>) => {
    await t.run(async (ctx) => ctx.db.patch('recurring', recurringId, { nextDate: today() }))
    await t.mutation(internal.recurring.processDue, {})
  }

  test('the next one has the changes; those already added stay', async () => {
    const { t, alice } = await setupPro()
    const recurringId = await alice.mutation(api.recurring.create, {
      ...rent,
      kind: 'personal',
      paymentMethod: 'upi',
      startDate: '2099-01-31',
    })
    await addNext(t, recurringId)
    // Editing stays free after a downgrade.
    await t.mutation(internal.billing.grant, { userId: 'test|alice', on: false })
    await alice.mutation(api.recurring.update, {
      ...rent,
      recurringId,
      description: ' Rent and water ',
      amountCents: 55_050,
      currency: 'EUR',
      category: 'other',
      paymentMethod: null,
      frequency: 'weekly',
      nextDate: '2099-03-04',
    })
    expect(await alice.query(api.recurring.list, {})).toMatchObject([
      {
        description: 'Rent and water',
        amountCents: 55_050,
        currency: 'EUR',
        category: 'other',
        paymentMethod: null,
        frequency: 'weekly',
        nextDate: '2099-03-04',
        paused: false,
      },
    ])
    await addNext(t, recurringId)
    const added = await t.run(async (ctx) => ctx.db.query('personalExpenses').collect())
    expect(added.map((e) => [e.description, e.amountCents, e.currency, e.paymentMethod])).toEqual([
      // Only how it's paid follows.
      ['Rent', 50_000, 'USD', undefined],
      ['Rent and water', 55_050, 'EUR', undefined],
    ])
  })

  test('a new “Paid with” reaches those already added, not ones retagged by hand or on a card', async () => {
    const { t, alice } = await setupPro()
    const edit = { ...rent, paymentMethod: 'upi' as const }
    const make = () => alice.mutation(api.recurring.create, { ...edit, kind: 'personal', startDate: '2099-01-01' })
    const recurringId = await make()
    const otherId = await make()
    for (let i = 0; i < 3; i++) await addNext(t, recurringId)
    await addNext(t, otherId)
    const added = () => t.run(async (ctx) => ctx.db.query('personalExpenses').collect())
    const methods = async () => (await added()).map((e) => e.paymentMethod)
    const [, byHand, onCard] = await added()
    const creditCardId = await alice.mutation(api.creditCards.create, { name: 'Regalia', currency: 'USD', statementDay: 5, dueDay: 20 })
    await t.run(async (ctx) => {
      await ctx.db.patch('personalExpenses', byHand._id, { paymentMethod: 'cash' })
      await ctx.db.patch('personalExpenses', onCard._id, { paymentMethod: 'card', creditCardId })
    })

    // An edit that leaves it alone changes nothing already added.
    await alice.mutation(api.recurring.update, { ...edit, recurringId, amountCents: 1 })
    expect(await methods()).toEqual(['upi', 'cash', 'card', 'upi'])
    await alice.mutation(api.recurring.update, { ...edit, recurringId, paymentMethod: 'card' })
    expect(await methods()).toEqual(['card', 'cash', 'card', 'upi'])
    // Cleared: the one on a credit card stays on its bill.
    await alice.mutation(api.recurring.update, { ...edit, recurringId, paymentMethod: null })
    expect(await methods()).toEqual([undefined, 'cash', 'card', 'upi'])
    expect((await added())[2].creditCardId).toBe(creditCardId)
  })

  test('a new “Paid with” reaches a linked friend’s copy and a group’s, for the same payer', async () => {
    const { t, alice } = await setupPro()
    const bob = as(t, 'Bob')
    const friendId = await alice.mutation(api.friends.create, { name: 'Bob', email: 'bob@example.com' })
    const { requests } = await bob.query(api.notifications.list, {})
    await bob.mutation(api.notifications.acceptRequest, { requestId: requests[0].id })
    const groupId = await alice.mutation(api.groups.create, { name: 'Flat', currency: 'USD', members: ['Cara'] })
    const edit = { ...rent, paymentMethod: 'upi' as const }
    const withBob = await alice.mutation(api.recurring.create, { ...edit, kind: 'friend', friendId, paidBy: 'me', startDate: '2099-01-01' })
    const inGroup = await alice.mutation(api.recurring.create, { ...edit, kind: 'group', groupId, paidBy: 'm1', startDate: '2099-01-01' })
    await addNext(t, withBob)
    await addNext(t, inGroup)
    const entries = () =>
      t.run(async (ctx) => (await ctx.db.query('friendEntries').collect()).map((e) => [e.userId, e.paymentMethod]))
    const inFlat = () => t.run(async (ctx) => (await ctx.db.query('groupExpenses').collect()).map((e) => e.paymentMethod))

    await alice.mutation(api.recurring.update, { ...edit, recurringId: withBob, paymentMethod: 'cash' })
    expect((await entries()).sort()).toEqual([['test|alice', 'cash'], ['test|bob', 'cash']])
    expect((await alice.query(api.friends.get, { friendId }))!.balances).toEqual({ USD: 25_000 })
    await alice.mutation(api.recurring.update, { ...edit, recurringId: inGroup, paymentMethod: 'cash' })
    expect(await inFlat()).toEqual(['cash'])

    // Someone else pays from now on: how you paid the earlier ones stands.
    await alice.mutation(api.recurring.update, { ...edit, recurringId: withBob, paidBy: 'friend', paymentMethod: 'card' })
    await alice.mutation(api.recurring.update, { ...edit, recurringId: inGroup, paidBy: 'm2', paymentMethod: 'card' })
    expect((await entries()).sort()).toEqual([['test|alice', 'cash'], ['test|bob', 'cash']])
    expect(await inFlat()).toEqual(['cash'])
  })

  test('with a friend: who pays and how it is shared change the balance', async () => {
    const { t, alice } = await setupPro()
    const friendId = await alice.mutation(api.friends.create, { name: 'Sam' })
    const recurringId = await alice.mutation(api.recurring.create, {
      ...rent,
      kind: 'friend',
      friendId,
      paidBy: 'me',
      split: 'equal',
      startDate: '2099-01-01',
    })
    // Left out, they stay.
    await alice.mutation(api.recurring.update, { ...rent, recurringId, amountCents: 10_000 })
    expect((await alice.query(api.recurring.list, {}))[0]).toMatchObject({ paidBy: 'me', split: 'equal' })
    await alice.mutation(api.recurring.update, { ...rent, recurringId, amountCents: 10_000, paidBy: 'friend', split: 'full' })
    await addNext(t, recurringId)
    expect((await alice.query(api.friends.get, { friendId }))!.balances).toEqual({ USD: -10_000 })
    await expect(
      alice.mutation(api.recurring.update, { ...rent, recurringId, paidBy: 'm1' }),
    ).rejects.toThrow('Say who pays it.')
  })

  test('in a group: payer and sharers must be in it, and the currency stays the group’s', async () => {
    const { t, alice } = await setupPro()
    const groupId = await alice.mutation(api.groups.create, {
      name: 'Flat',
      currency: 'USD',
      members: ['Bob', 'Cara'],
    })
    const recurringId = await alice.mutation(api.recurring.create, {
      ...rent,
      kind: 'group',
      groupId,
      paidBy: 'm1',
      startDate: '2099-01-01',
    })
    const edit = { ...rent, recurringId, currency: 'EUR' as const, amountCents: 9_000 }
    await expect(alice.mutation(api.recurring.update, { ...edit, paidBy: 'm9' })).rejects.toThrow('not a member')
    await expect(alice.mutation(api.recurring.update, { ...edit, splitAmong: ['m1', 'm9'] })).rejects.toThrow('between group members')
    await expect(alice.mutation(api.recurring.update, { ...edit, splitAmong: [] })).rejects.toThrow('at least one person')

    await alice.mutation(api.recurring.update, { ...edit, paidBy: 'm2', splitAmong: ['m1', 'm2'] })
    expect((await alice.query(api.recurring.list, {}))[0]).toMatchObject({
      currency: 'USD',
      paidBy: 'm2',
      splitAmong: ['m1', 'm2'],
    })
    await addNext(t, recurringId)
    const group = await alice.query(api.groups.get, { groupId })
    expect(group!.members.map((m) => m.netCents)).toEqual([-4_500, 4_500, 0])

    await alice.mutation(api.groups.remove, { groupId })
    await expect(alice.mutation(api.recurring.update, edit)).rejects.toThrow('That group doesn’t exist.')
  })

  test('the 31st survives an edit that leaves the date, and follows one that moves it', async () => {
    const { t, alice } = await setupPro()
    const recurringId = await alice.mutation(api.recurring.create, { ...rent, kind: 'personal', startDate: '2099-01-31' })
    await t.run(async (ctx) => ctx.db.patch('recurring', recurringId, { nextDate: '2099-02-28' }))
    const anchor = () => t.run(async (ctx) => (await ctx.db.get('recurring', recurringId))!.anchorDay)
    await alice.mutation(api.recurring.update, { ...rent, recurringId, amountCents: 1 })
    expect(await anchor()).toBe(31)
    await alice.mutation(api.recurring.update, { ...rent, recurringId, nextDate: '2099-02-15' })
    expect(await anchor()).toBe(15)
    // From weekly to monthly, it repeats on the day it's next due.
    await t.run(async (ctx) => ctx.db.patch('recurring', recurringId, { frequency: 'weekly', nextDate: '2099-02-22' }))
    await alice.mutation(api.recurring.update, { ...rent, recurringId })
    expect(await anchor()).toBe(22)
  })

  test('moving it to today adds it now, unless it is paused; the past is refused', async () => {
    vi.useFakeTimers()
    try {
      const { t, alice } = await setupPro()
      const recurringId = await alice.mutation(api.recurring.create, { ...rent, kind: 'personal', startDate: '2099-01-01' })
      const count = () => t.run(async (ctx) => (await ctx.db.query('personalExpenses').collect()).length)
      await expect(
        alice.mutation(api.recurring.update, { ...rent, recurringId, nextDate: '2020-01-01' }),
      ).rejects.toThrow('Pick today or a later date.')

      await alice.mutation(api.recurring.setPaused, { recurringId, paused: true })
      await alice.mutation(api.recurring.update, { ...rent, recurringId, nextDate: today() })
      await t.finishAllScheduledFunctions(vi.runAllTimers)
      expect(await count()).toBe(0)

      await alice.mutation(api.recurring.setPaused, { recurringId, paused: false })
      await alice.mutation(api.recurring.update, { ...rent, recurringId })
      await t.finishAllScheduledFunctions(vi.runAllTimers)
      expect(await count()).toBe(1)
      // Saved again without a date: nothing is added twice.
      await alice.mutation(api.recurring.update, { ...rent, recurringId })
      await t.finishAllScheduledFunctions(vi.runAllTimers)
      expect(await count()).toBe(1)
    } finally {
      vi.useRealTimers()
    }
  })

  test('bad input, someone else’s, and a stopped one are refused', async () => {
    const { t, alice } = await setupPro()
    const recurringId = await alice.mutation(api.recurring.create, { ...rent, kind: 'personal', startDate: '2099-01-01' })
    const edit = { ...rent, recurringId }
    await expect(alice.mutation(api.recurring.update, { ...edit, description: '  ' })).rejects.toThrow()
    await expect(alice.mutation(api.recurring.update, { ...edit, amountCents: 0 })).rejects.toThrow()
    await expect(alice.mutation(api.recurring.update, { ...edit, nextDate: '2099-02-31' })).rejects.toThrow()
    await expect(as(t, 'Bob').mutation(api.recurring.update, { ...edit, amountCents: 1 })).rejects.toThrow('gone')
    await expect(t.mutation(api.recurring.update, edit)).rejects.toThrow()
    expect((await alice.query(api.recurring.list, {}))[0]).toMatchObject({ amountCents: 50_000, nextDate: '2099-01-01' })
    await alice.mutation(api.recurring.remove, { recurringId })
    await expect(alice.mutation(api.recurring.update, edit)).rejects.toThrow('gone')
  })
})
