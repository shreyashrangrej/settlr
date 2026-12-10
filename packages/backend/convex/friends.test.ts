import { describe, expect, test } from 'vitest'

import { api, internal } from './_generated/api'
import { as, givePro, setup, today } from './test.setup'
import { REMINDER_EMAILS_PER_DAY } from './usage'

const dinner = {
  description: 'Dinner',
  amountCents: 1001,
  currency: 'USD' as const,
  category: 'food' as const,
  date: today(),
}

describe('one-on-one balances', () => {
  test('an equal split: the payer absorbs the odd cent', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const friendId = await alice.mutation(api.friends.create, { name: 'Sam' })
    await alice.mutation(api.friends.addExpense, {
      friendId,
      ...dinner,
      paidBy: 'me',
      split: 'equal',
    })
    expect((await alice.query(api.friends.get, { friendId }))!.balances).toEqual({ USD: 500 })
  })

  test('full and exact splits, and a payment that settles it', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const friendId = await alice.mutation(api.friends.create, { name: 'Sam' })
    // Sam paid Alice's lunch in full: Alice owes 12.
    await alice.mutation(api.friends.addExpense, {
      friendId,
      ...dinner,
      amountCents: 1200,
      paidBy: 'friend',
      split: 'full',
    })
    // Alice paid 30 and Sam owes 10 of it.
    await alice.mutation(api.friends.addExpense, {
      friendId,
      ...dinner,
      amountCents: 3000,
      paidBy: 'me',
      split: 'exact',
      owedCents: 1000,
    })
    expect((await alice.query(api.friends.get, { friendId }))!.balances).toEqual({ USD: -200 })

    await alice.mutation(api.friends.addPayment, {
      friendId,
      amountCents: 200,
      currency: 'USD',
      paidBy: 'me',
      date: today(),
    })
    // Settled balances are dropped, not kept as zero.
    expect((await alice.query(api.friends.get, { friendId }))!.balances).toEqual({})
  })

  test('an exact share larger than the amount is refused', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const friendId = await alice.mutation(api.friends.create, { name: 'Sam' })
    await expect(
      alice.mutation(api.friends.addExpense, {
        friendId,
        ...dinner,
        paidBy: 'me',
        split: 'exact',
        owedCents: 5000,
      }),
    ).rejects.toThrow('between zero and the amount')
  })

  test('friend names are unique per person', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    await alice.mutation(api.friends.create, { name: 'Sam' })
    await expect(alice.mutation(api.friends.create, { name: 'sam' })).rejects.toThrow(
      'already have a friend called',
    )
    // Someone else can have their own Sam.
    await as(t, 'Bob').mutation(api.friends.create, { name: 'Sam' })
  })
})

describe('linked friends', () => {
  test('after a request is accepted, both sides see the same ledger', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const bob = as(t, 'Bob')
    const aliceSideId = await alice.mutation(api.friends.create, {
      name: 'Bob',
      email: 'bob@example.com',
    })
    // History from before the link is shared too.
    await alice.mutation(api.friends.addExpense, {
      friendId: aliceSideId,
      ...dinner,
      amountCents: 4000,
      paidBy: 'me',
      split: 'equal',
    })

    const { requests } = await bob.query(api.notifications.list, {})
    expect(requests).toMatchObject([{ fromName: 'Alice', fromEmail: 'alice@example.com' }])
    const bobSideId = await bob.mutation(api.notifications.acceptRequest, {
      requestId: requests[0].id,
    })

    expect((await alice.query(api.friends.get, { friendId: aliceSideId }))!.status).toBe('linked')
    expect((await bob.query(api.friends.get, { friendId: bobSideId }))!.balances).toEqual({
      USD: -2000,
    })

    // A new expense from Bob's side shows up, flipped, on Alice's.
    await bob.mutation(api.friends.addExpense, {
      friendId: bobSideId,
      ...dinner,
      amountCents: 1000,
      paidBy: 'me',
      split: 'full',
    })
    expect((await alice.query(api.friends.get, { friendId: aliceSideId }))!.balances).toEqual({
      USD: 1000,
    })
    expect((await bob.query(api.friends.get, { friendId: bobSideId }))!.balances).toEqual({
      USD: -1000,
    })
    const { items } = await alice.query(api.notifications.list, {})
    expect(items[0]).toMatchObject({ kind: 'friend_expense', actorName: 'Bob' })
  })

  test('only the addressee can accept a request', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    await alice.mutation(api.friends.create, { name: 'Bob', email: 'bob@example.com' })
    const { requests } = await as(t, 'Bob').query(api.notifications.list, {})
    await expect(
      as(t, 'Mallory').mutation(api.notifications.acceptRequest, { requestId: requests[0].id }),
    ).rejects.toThrow('no longer available')
  })

  test('you can’t read or change someone else’s friend', async () => {
    const t = setup()
    const friendId = await as(t, 'Alice').mutation(api.friends.create, { name: 'Sam' })
    const mallory = as(t, 'Mallory')
    expect(await mallory.query(api.friends.get, { friendId })).toBeNull()
    await expect(
      mallory.mutation(api.friends.addExpense, {
        friendId,
        ...dinner,
        paidBy: 'me',
        split: 'equal',
      }),
    ).rejects.toThrow('doesn’t exist')
  })

  test('changing a confirmed payment asks for confirmation again', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const bob = as(t, 'Bob')
    const friendId = await alice.mutation(api.friends.create, { name: 'Bob', email: 'bob@example.com' })
    const { requests } = await bob.query(api.notifications.list, {})
    const bobSideId = await bob.mutation(api.notifications.acceptRequest, {
      requestId: requests[0].id,
    })
    const list = { q: '', category: 'all', paidBy: '', sort: 'date', order: 'desc', limit: 10 } as const
    const payment = { amountCents: 100, currency: 'USD' as const, paidBy: 'me' as const, date: today() }
    await alice.mutation(api.friends.addPayment, { friendId, ...payment })
    const [bobsCopy] = (await bob.query(api.friends.entries, { friendId: bobSideId, ...list })).items
    await bob.mutation(api.friends.answerPayment, { entryId: bobsCopy.id, confirm: true })

    const [alicesCopy] = (await alice.query(api.friends.entries, { friendId, ...list })).items
    // A new note alone keeps it confirmed; a new amount doesn't.
    await alice.mutation(api.friends.updatePayment, { entryId: alicesCopy.id, ...payment, note: 'Cash' })
    expect((await bob.query(api.friends.entries, { friendId: bobSideId, ...list })).items[0]).toMatchObject({
      canConfirm: false,
    })
    await alice.mutation(api.friends.updatePayment, {
      entryId: alicesCopy.id,
      ...payment,
      amountCents: 100_000,
    })
    expect((await bob.query(api.friends.entries, { friendId: bobSideId, ...list })).items[0]).toMatchObject({
      amountCents: 100_000,
      canConfirm: true,
    })
  })
})

describe('reminders', () => {
  test('reminder emails to friends who aren’t on Settlr are Pro, and capped per day', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const friendId = await alice.mutation(api.friends.create, { name: 'Sam', email: 'sam@example.com' })
    await alice.mutation(api.friends.addExpense, { friendId, ...dinner, paidBy: 'me', split: 'full' })
    await expect(alice.mutation(api.friends.remind, { friendId })).rejects.toThrow('Settlr Pro')
    await givePro(t, 'Alice')
    const remind = async (n: number) => {
      const friendId = await alice.mutation(api.friends.create, {
        name: `Friend ${n}`,
        email: `friend${n}@example.com`,
      })
      await alice.mutation(api.friends.addExpense, { friendId, ...dinner, paidBy: 'me', split: 'full' })
      return await alice.mutation(api.friends.remind, { friendId })
    }
    for (let n = 1; n <= REMINDER_EMAILS_PER_DAY; n++) expect(await remind(n)).toBe('email')
    await expect(remind(REMINDER_EMAILS_PER_DAY + 1)).rejects.toThrow('reminders a day')
  })
})

describe('a single entry', () => {
  test('matches the ledger’s row, and is null for anyone else or another friend', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const friendId = await alice.mutation(api.friends.create, { name: 'Sam' })
    const otherFriend = await alice.mutation(api.friends.create, { name: 'Lee' })
    const entryId = await alice.mutation(api.friends.addExpense, {
      friendId,
      ...dinner,
      paidBy: 'me',
      split: 'equal',
    })
    const ledger = await alice.query(api.friends.entries, {
      friendId,
      q: '',
      category: 'all',
      paidBy: '',
      sort: 'date',
      order: 'desc',
      limit: 10,
    })
    expect(await alice.query(api.friends.entry, { friendId, entryId })).toEqual(ledger.items[0])
    expect(await alice.query(api.friends.entry, { friendId: otherFriend, entryId })).toBeNull()
    expect(await alice.query(api.friends.entry, { friendId, entryId: 'not-an-id' })).toBeNull()
    expect(await as(t, 'Mallory').query(api.friends.entry, { friendId, entryId })).toBeNull()
  })
})

describe('denormalized friend summary', () => {
  test('tracks add, edit, currency change, delete, restore, and legacy backfill accurately', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const friendId = await alice.mutation(api.friends.create, { name: 'Sam' })
    expect(await alice.query(api.friends.summary, { friendId })).toEqual({
      totals: [],
      truncated: false,
    })

    const e1 = await alice.mutation(api.friends.addExpense, {
      friendId,
      ...dinner,
      amountCents: 2000,
      paidBy: 'me',
      split: 'equal',
    })
    // Payments don't count toward expense summary.
    await alice.mutation(api.friends.addPayment, {
      friendId,
      amountCents: 500,
      currency: 'USD',
      paidBy: 'friend',
      date: today(),
    })
    expect(await alice.query(api.friends.summary, { friendId })).toEqual({
      totals: [{ currency: 'USD', count: 1, totalCents: 2000, shareCents: 1000 }],
      truncated: false,
    })

    // Edit changes currency and amount.
    await alice.mutation(api.friends.updateExpense, {
      entryId: e1,
      description: 'Train',
      amountCents: 3000,
      currency: 'EUR',
      category: 'transport',
      paidBy: 'friend',
      split: 'full',
      date: today(),
      receiptId: null,
    })
    expect(await alice.query(api.friends.summary, { friendId })).toEqual({
      totals: [{ currency: 'EUR', count: 1, totalCents: 3000, shareCents: 3000 }],
      truncated: false,
    })

    // Delete moves to trash and zeroes out summary; restore brings it back.
    const trashId = await alice.mutation(api.friends.removeEntry, { entryId: e1 })
    expect(await alice.query(api.friends.summary, { friendId })).toEqual({
      totals: [],
      truncated: false,
    })
    await alice.mutation(api.trash.restore, { trashId: trashId! })
    expect(await alice.query(api.friends.summary, { friendId })).toEqual({
      totals: [{ currency: 'EUR', count: 1, totalCents: 3000, shareCents: 3000 }],
      truncated: false,
    })

    // Legacy rows without `expenseSummary` still compute accurately and backfill cleanly.
    await t.run((ctx) => ctx.db.patch('friends', friendId, { expenseSummary: undefined }))
    expect(await alice.query(api.friends.summary, { friendId })).toEqual({
      totals: [{ currency: 'EUR', count: 1, totalCents: 3000, shareCents: 3000 }],
      truncated: false,
    })
    await t.mutation(internal.friends.backfillSummary, {})
    const doc = await t.run((ctx) => ctx.db.get('friends', friendId))
    expect(doc?.expenseSummary).toEqual({
      EUR: { count: 1, totalCents: 3000, shareCents: 3000 },
    })
    expect(await alice.query(api.friends.summary, { friendId })).toEqual({
      totals: [{ currency: 'EUR', count: 1, totalCents: 3000, shareCents: 3000 }],
      truncated: false,
    })
  })
})
