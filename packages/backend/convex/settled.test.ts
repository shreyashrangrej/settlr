import { describe, expect, test } from 'vitest'

import { api } from './_generated/api'
import { as, setup, type Backend } from './test.setup'

// Settled history (lib/settled.ts): the last day a ledger was all square,
// and the lists that fold everything up to it away.

const unfiltered: {
  q: string
  category: string
  paidBy: ''
  sort: 'date' | 'amount'
  order: 'desc' | 'asc'
  limit: number
} = { q: '', category: 'all', paidBy: '', sort: 'date', order: 'desc', limit: 20 }

async function friendLedger(t: Backend) {
  const alice = as(t, 'Alice')
  const friendId = await alice.mutation(api.friends.create, { name: 'Sam' })
  const expense = (description: string, date: string, amountCents = 1000, currency: 'USD' | 'INR' = 'USD') =>
    alice.mutation(api.friends.addExpense, {
      friendId,
      description,
      amountCents,
      currency,
      category: 'food',
      date,
      paidBy: 'me',
      split: 'equal',
    })
  // Sam pays back what he owes.
  const payment = (date: string, amountCents = 500, currency: 'USD' | 'INR' = 'USD') =>
    alice.mutation(api.friends.addPayment, { friendId, amountCents, currency, paidBy: 'friend', date })
  const entries = (args: Partial<typeof unfiltered> & { settled?: 'hide' | 'show' } = {}) =>
    alice.query(api.friends.entries, { friendId, ...unfiltered, ...args })
  const titles = async (args: Parameters<typeof entries>[0] = {}) =>
    (await entries(args)).items.map((e) => (e.kind === 'expense' ? e.description : `paid ${e.date}`))
  return { alice, friendId, expense, payment, entries, titles }
}

describe('a friend’s settled history', () => {
  test('everything up to the last day you were square folds away', async () => {
    const t = setup()
    const { expense, payment, entries, titles } = await friendLedger(t)
    await expense('Lunch', '2026-01-01')
    await payment('2026-01-05')
    await expense('Taxi', '2026-01-10')

    expect((await entries({ settled: 'show' })).settledThrough).toBe('2026-01-05')
    expect(await titles({ settled: 'hide' })).toEqual(['Taxi'])
    // Shown, or by an app that doesn't ask, it's all there.
    expect(await titles({ settled: 'show' })).toEqual(['Taxi', 'paid 2026-01-05', 'Lunch'])
    expect(await titles()).toEqual(['Taxi', 'paid 2026-01-05', 'Lunch'])
    // That one doesn't hear about it at all.
    const plain = await entries()
    expect(plain.settledThrough).toBeNull()
    expect(plain.items.every((e) => !e.settled)).toBe(true)
    // Oldest first and by amount leave the same rows out.
    expect(await titles({ settled: 'hide', order: 'asc' })).toEqual(['Taxi'])
    expect(await titles({ settled: 'hide', sort: 'amount' })).toEqual(['Taxi'])
  })

  test('a ledger that has never been square folds nothing', async () => {
    const t = setup()
    const { expense, payment, entries, titles } = await friendLedger(t)
    await expense('Lunch', '2026-01-01')
    await payment('2026-01-05', 300)
    expect((await entries({ settled: 'show' })).settledThrough).toBeNull()
    expect(await titles({ settled: 'hide' })).toEqual(['paid 2026-01-05', 'Lunch'])
  })

  test('square today: it’s all history, through the latest entry', async () => {
    const t = setup()
    const { expense, payment, entries } = await friendLedger(t)
    await expense('Lunch', '2026-01-01')
    await expense('Dinner', '2026-02-01')
    await payment('2026-02-03', 1000)
    const page = await entries({ settled: 'hide' })
    expect(page.settledThrough).toBe('2026-02-03')
    expect(page.items).toEqual([])
    expect(page.hasMore).toBe(false)
  })

  test('a payment on the same day as the expense settles that day', async () => {
    const t = setup()
    const { expense, payment, entries, titles } = await friendLedger(t)
    await expense('Lunch', '2026-01-01')
    await payment('2026-01-01')
    await expense('Taxi', '2026-01-02')
    expect((await entries({ settled: 'show' })).settledThrough).toBe('2026-01-01')
    expect(await titles({ settled: 'hide' })).toEqual(['Taxi'])
  })

  test('settled earlier the same day: only what came after it stays open', async () => {
    const t = setup()
    const { expense, payment, entries, titles } = await friendLedger(t)
    await expense('Lunch', '2026-01-01')
    await payment('2026-01-01')
    await expense('Coffee', '2026-01-01')
    expect((await entries({ settled: 'show' })).settledThrough).toBe('2026-01-01')
    expect(await titles({ settled: 'hide' })).toEqual(['Coffee'])
    expect(await titles({ settled: 'hide', sort: 'amount' })).toEqual(['Coffee'])
    // Each row says which side of it it's on.
    const shown = await entries({ settled: 'show' })
    expect(shown.items.map((e) => e.settled)).toEqual([false, true, true])
  })

  test('the latest square point wins, and owing in another currency isn’t square', async () => {
    const t = setup()
    const { expense, payment, entries } = await friendLedger(t)
    await expense('Lunch', '2026-01-01')
    await payment('2026-01-02')
    await expense('Dinner', '2026-01-03')
    await payment('2026-01-04')
    await expense('Taxi', '2026-01-05')
    expect((await entries({ settled: 'show' })).settledThrough).toBe('2026-01-04')

    // Rupees owed from before then: not square in both until they're paid.
    const two = await friendLedger(setup())
    await two.expense('Lunch', '2026-01-01')
    await two.expense('Chai', '2026-01-01', 200, 'INR')
    await two.payment('2026-01-02')
    expect((await two.entries({ settled: 'show' })).settledThrough).toBeNull()
    await two.payment('2026-01-03', 100, 'INR')
    expect((await two.entries({ settled: 'show' })).settledThrough).toBe('2026-01-03')
  })

  test('something added after settling up stays open, even dated before it', async () => {
    const t = setup()
    const { alice, expense, payment, entries, titles } = await friendLedger(t)
    await expense('Lunch', '2026-01-01')
    await payment('2026-01-05')
    await expense('Taxi', '2026-01-10')
    expect((await entries({ settled: 'show' })).settledThrough).toBe('2026-01-05')

    // Forgotten until now, but from before the payment: still owed, and
    // the settling stands.
    const late = await expense('Coffee', '2026-01-03', 400)
    expect((await entries({ settled: 'show' })).settledThrough).toBe('2026-01-05')
    expect(await titles({ settled: 'hide' })).toEqual(['Taxi', 'Coffee'])
    // Shown, the open ones still come first.
    expect(await titles({ settled: 'show' })).toEqual(['Taxi', 'Coffee', 'paid 2026-01-05', 'Lunch'])
    // The plain list is in date order.
    expect(await titles()).toEqual(['Taxi', 'paid 2026-01-05', 'Coffee', 'Lunch'])
    await alice.mutation(api.friends.removeEntry, { entryId: late })
    expect((await entries({ settled: 'show' })).settledThrough).toBe('2026-01-05')

    // Taking back the payment undoes it.
    const paid = (await entries({ settled: 'show' })).items.find((e) => e.kind === 'payment')!.id
    await alice.mutation(api.friends.removeEntry, { entryId: paid })
    expect((await entries({ settled: 'show' })).settledThrough).toBeNull()
    expect(await titles({ settled: 'hide' })).toEqual(['Taxi', 'Lunch'])
  })

  test('editing a settled expense opens its history again', async () => {
    const t = setup()
    const { alice, expense, payment, entries } = await friendLedger(t)
    const lunch = await expense('Lunch', '2026-01-01')
    await payment('2026-01-05')
    expect((await entries({ settled: 'show' })).settledThrough).toBe('2026-01-05')
    await alice.mutation(api.friends.updateExpense, {
      entryId: lunch,
      description: 'Lunch',
      amountCents: 1600,
      currency: 'USD',
      category: 'food',
      date: '2026-01-01',
      paidBy: 'me',
      split: 'equal',
      receiptId: null,
    })
    expect((await entries({ settled: 'show' })).settledThrough).toBeNull()
  })

  test('filters and searches list everything that matches', async () => {
    const t = setup()
    const { expense, payment, entries, titles } = await friendLedger(t)
    await expense('Lunch', '2026-01-01')
    await payment('2026-01-05')
    await expense('Taxi', '2026-01-10')

    const byMe = await entries({ settled: 'hide', paidBy: 'me' } as never)
    expect(byMe.settledThrough).toBeNull()
    expect(byMe.items.map((e) => e.kind === 'expense' && e.description)).toEqual(['Taxi', 'Lunch'])
    expect(await titles({ settled: 'hide', category: 'food' })).toEqual(['Taxi', 'Lunch'])
    expect(await titles({ settled: 'hide', q: 'lunch' })).toEqual(['Lunch'])
  })

  test('a payment waiting to be confirmed keeps its day open', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const bob = as(t, 'Bob')
    const friendId = await alice.mutation(api.friends.create, { name: 'Bob', email: 'bob@example.com' })
    const { requests } = await bob.query(api.notifications.list, {})
    await bob.mutation(api.notifications.acceptRequest, { requestId: requests[0].id })
    await alice.mutation(api.friends.addExpense, {
      friendId,
      description: 'Lunch',
      amountCents: 1000,
      currency: 'USD',
      category: 'food',
      date: '2026-01-01',
      paidBy: 'me',
      split: 'equal',
    })
    // Bob says he paid Alice back.
    const bobsFriend = (await bob.query(api.friends.list, {}))[0]
    await bob.mutation(api.friends.addPayment, {
      friendId: bobsFriend.id,
      amountCents: 500,
      currency: 'USD',
      paidBy: 'me',
      date: '2026-01-05',
    })
    const page = await alice.query(api.friends.entries, { friendId, ...unfiltered, settled: 'hide' })
    expect(page.settledThrough).toBeNull()
    const waiting = page.items.find((e) => e.kind === 'payment')!
    expect(waiting.canConfirm).toBe(true)

    await alice.mutation(api.friends.answerPayment, { entryId: waiting.id, confirm: true })
    expect((await alice.query(api.friends.entries, { friendId, ...unfiltered, settled: 'show' })).settledThrough).toBe('2026-01-05')
  })

  test('shown, the settled rows follow the open ones across "Show more"', async () => {
    const t = setup()
    const { expense, payment, entries, titles } = await friendLedger(t)
    await expense('Lunch', '2026-01-01')
    await payment('2026-01-05')
    await expense('Taxi', '2026-01-10')
    expect(await entries({ settled: 'show', limit: 2 })).toMatchObject({ hasMore: true })
    expect(await titles({ settled: 'show', limit: 2 })).toEqual(['Taxi', 'paid 2026-01-05'])
    expect(await titles({ settled: 'show', limit: 2, sort: 'amount' })).toEqual(['Taxi', 'Lunch'])
    expect(await titles({ settled: 'show', order: 'asc' })).toEqual(['Taxi', 'Lunch', 'paid 2026-01-05'])
  })

  test('"Show more" counts only what isn’t folded away', async () => {
    const t = setup()
    const { expense, payment, entries } = await friendLedger(t)
    await expense('Lunch', '2026-01-01')
    await payment('2026-01-05')
    for (const day of ['11', '12', '13']) await expense(`Taxi ${day}`, `2026-01-${day}`)
    expect(await entries({ settled: 'hide', limit: 2 })).toMatchObject({ hasMore: true, settledThrough: '2026-01-05' })
    const all = await entries({ settled: 'hide', limit: 3 })
    expect(all.hasMore).toBe(false)
    expect(all.items).toHaveLength(3)
  })

  test('someone else’s ledger reads as empty', async () => {
    const t = setup()
    const { friendId, expense, payment } = await friendLedger(t)
    await expense('Lunch', '2026-01-01')
    await payment('2026-01-05')
    const theirs = await as(t, 'Mallory').query(api.friends.entries, { friendId, ...unfiltered, settled: 'show' })
    expect(theirs).toEqual({ items: [], hasMore: false, settledThrough: null })
  })
})

// Alice (m1), Bob (m2) and Cara (m3), in INR.
async function groupLedger(t: Backend) {
  const alice = as(t, 'Alice')
  const groupId = await alice.mutation(api.groups.create, { name: 'Flat', currency: 'INR', members: ['Bob', 'Cara'] })
  const expense = (description: string, date: string, amountCents = 900, paidBy = 'm1') =>
    alice.mutation(api.groups.addExpense, {
      groupId,
      description,
      amountCents,
      paidBy,
      splitAmong: ['m1', 'm2', 'm3'],
      category: 'food',
      date,
    })
  const payment = (from: string, to: string, amountCents: number, date: string) =>
    alice.mutation(api.groups.addPayment, { groupId, from, to, amountCents, date })
  const expenses = (args: Partial<typeof unfiltered> & { settled?: 'hide' | 'show' } = {}) =>
    alice.query(api.groups.expenses, { groupId, ...unfiltered, ...args })
  const titles = async (args: Parameters<typeof expenses>[0] = {}) =>
    (await expenses(args)).items.map((e) => e.description)
  return { alice, groupId, expense, payment, expenses, titles }
}

describe('a group’s settled history', () => {
  test('square only once everyone has paid back', async () => {
    const t = setup()
    const { alice, groupId, expense, payment, expenses, titles } = await groupLedger(t)
    await expense('Groceries', '2026-03-01')
    await payment('m2', 'm1', 300, '2026-03-02')
    // Cara still owes.
    await expense('Pizza', '2026-03-03', 600, 'm2')
    expect((await expenses({ settled: 'show' })).settledThrough).toBeNull()

    // Pizza: Alice and Cara owe Bob 200 each; Cara also owes Alice 300.
    await payment('m3', 'm1', 300, '2026-03-04')
    await payment('m3', 'm2', 200, '2026-03-04')
    await payment('m1', 'm2', 200, '2026-03-05')
    await expense('Movie', '2026-03-06')
    expect((await expenses({ settled: 'show' })).settledThrough).toBe('2026-03-05')
    expect(await titles({ settled: 'hide' })).toEqual(['Movie'])
    expect(await titles()).toEqual(['Movie', 'Pizza', 'Groceries'])
    expect((await expenses({ settled: 'show' })).items.map((e) => e.settled)).toEqual([false, true, true])

    // The payments that settled it are marked too.
    const payments = await alice.query(api.groups.payments, { groupId })
    expect(payments.map((p) => [p.date, p.settled])).toEqual([
      ['2026-03-05', true],
      ['2026-03-04', true],
      ['2026-03-04', true],
      ['2026-03-02', true],
    ])
  })

  test('an unequal split is undone by its own shares', async () => {
    const t = setup()
    const { alice, groupId, payment, expenses, titles } = await groupLedger(t)
    await alice.mutation(api.groups.addExpense, {
      groupId,
      description: 'Rent',
      amountCents: 1000,
      paidBy: 'm1',
      splitAmong: ['m1', 'm2', 'm3'],
      split: { mode: 'exact', inputs: { m1: 500, m2: 300, m3: 200 } },
      category: 'rent',
      date: '2026-04-01',
    })
    await payment('m2', 'm1', 300, '2026-04-02')
    await payment('m3', 'm1', 200, '2026-04-03')
    const payLater = await payment('m2', 'm1', 100, '2026-04-04')
    // Bob overpaid: not square after it.
    expect((await expenses({ settled: 'show' })).settledThrough).toBe('2026-04-03')
    expect(await titles({ settled: 'hide' })).toEqual([])
    const payments = await alice.query(api.groups.payments, { groupId })
    expect(payments.map((p) => p.settled)).toEqual([false, true, true])

    await alice.mutation(api.groups.removePayment, { paymentId: payLater })
    expect((await expenses({ settled: 'show' })).settledThrough).toBe('2026-04-03')
  })

  test('settled earlier the same day, a group keeps only the newer ones open', async () => {
    const t = setup()
    const { alice, groupId, expense, payment, titles } = await groupLedger(t)
    await expense('Groceries', '2026-03-01')
    await payment('m2', 'm1', 300, '2026-03-01')
    await payment('m3', 'm1', 300, '2026-03-01')
    await expense('Movie', '2026-03-01')
    expect(await titles({ settled: 'hide' })).toEqual(['Movie'])
    const payments = await alice.query(api.groups.payments, { groupId })
    expect(payments.map((p) => p.settled)).toEqual([true, true])
  })

  test('a group nobody else can see stays unreadable', async () => {
    const t = setup()
    const { groupId, expense, payment } = await groupLedger(t)
    await expense('Groceries', '2026-03-01')
    await payment('m2', 'm1', 300, '2026-03-02')
    const mallory = as(t, 'Mallory')
    expect(await mallory.query(api.groups.expenses, { groupId, ...unfiltered, settled: 'hide' })).toEqual({
      items: [],
      hasMore: false,
      settledThrough: null,
    })
    expect(await mallory.query(api.groups.payments, { groupId })).toEqual([])
  })
})
