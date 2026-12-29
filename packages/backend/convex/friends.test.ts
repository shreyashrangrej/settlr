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

describe('a linked friend across groups', () => {
  test('each group says who to record the payment between', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const bob = as(t, 'Bob')
    const friendId = await alice.mutation(api.friends.create, { name: 'Bob', email: 'bob@example.com' })
    const { requests } = await bob.query(api.notifications.list, {})
    await bob.mutation(api.notifications.acceptRequest, { requestId: requests[0].id })
    const groupId = await alice.mutation(api.groups.create, { name: 'Flat', currency: 'INR', members: ['Cara', 'Bob'] })
    const token = await alice.mutation(api.groups.setLink, { groupId, link: 'invite', enabled: true })
    await bob.mutation(api.groups.join, { token: token!, memberId: 'm3' })
    await alice.mutation(api.groups.addExpense, {
      groupId,
      description: 'Rent',
      amountCents: 3000,
      paidBy: 'm1',
      splitAmong: ['m1', 'm3'],
      category: 'rent',
      date: today(),
    })

    const { groups } = (await alice.query(api.friends.overview, { friendId }))!
    expect(groups).toEqual([{ groupId, name: 'Flat', currency: 'INR', cents: 1500, me: 'm1', them: 'm3' }])
    // Those ids record the payment that clears it.
    await alice.mutation(api.groups.addPayment, { groupId, from: groups[0].them, to: groups[0].me, amountCents: 1500, date: today() })
    expect((await alice.query(api.friends.overview, { friendId }))!.groups).toEqual([])
    // Nobody else can read it.
    expect(await as(t, 'Mallory').query(api.friends.overview, { friendId })).toBeNull()
  })
})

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

  test('an edit that leaves tags out keeps them; an empty list clears them', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const friendId = await alice.mutation(api.friends.create, { name: 'Sam' })
    const shared = { ...dinner, paidBy: 'me' as const, split: 'equal' as const }
    const entryId = await alice.mutation(api.friends.addExpense, { friendId, ...shared, tags: ['date-night'] })
    const edit = { entryId, ...shared, amountCents: 2000, receiptId: null }
    const saved = () => alice.query(api.friends.entry, { friendId, entryId })
    await alice.mutation(api.friends.updateExpense, edit)
    expect(await saved()).toMatchObject({ amountCents: 2000, tags: ['date-night'] })
    await alice.mutation(api.friends.updateExpense, { ...edit, tags: [] })
    expect(await saved()).not.toHaveProperty('tags')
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
    // Everything but `settled`, which only the list works out.
    const { settled: _, ...row } = ledger.items[0]
    expect(await alice.query(api.friends.entry, { friendId, entryId })).toEqual(row)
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

  test('linked counterpart expenseSummary stays in sync through accept, add, edit, delete, restore and rejected payment', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const bob = as(t, 'Bob')

    const aliceSideId = await alice.mutation(api.friends.create, {
      name: 'Bob',
      email: 'bob@example.com',
    })
    // Pre-link history: Alice pays 40 USD split equally.
    await alice.mutation(api.friends.addExpense, {
      friendId: aliceSideId,
      ...dinner,
      amountCents: 4000,
      paidBy: 'me',
      split: 'equal',
    })

    // Bob accepts -> recomputeBalances populates both sides' expenseSummary.
    const { requests } = await bob.query(api.notifications.list, {})
    const bobSideId = await bob.mutation(api.notifications.acceptRequest, {
      requestId: requests[0].id,
    })

    const readSummary = (id: typeof aliceSideId) =>
      t.run(async (ctx) => (await ctx.db.get('friends', id))?.expenseSummary)

    expect(await readSummary(aliceSideId)).toEqual({
      USD: { count: 1, totalCents: 4000, shareCents: 2000 },
    })
    expect(await readSummary(bobSideId)).toEqual({
      USD: { count: 1, totalCents: 4000, shareCents: 2000 },
    })

    // Alice adds a full-split EUR expense -> Alice's share is 0, Bob's share is 1000.
    const aliceEurId = await alice.mutation(api.friends.addExpense, {
      friendId: aliceSideId,
      ...dinner,
      description: 'Ticket',
      amountCents: 1000,
      currency: 'EUR',
      paidBy: 'me',
      split: 'full',
    })
    expect(await readSummary(aliceSideId)).toEqual({
      USD: { count: 1, totalCents: 4000, shareCents: 2000 },
      EUR: { count: 1, totalCents: 1000, shareCents: 0 },
    })
    expect(await readSummary(bobSideId)).toEqual({
      USD: { count: 1, totalCents: 4000, shareCents: 2000 },
      EUR: { count: 1, totalCents: 1000, shareCents: 1000 },
    })

    // Bob edits his mirrored copy: EUR -> GBP, amount 2400, Bob paid, exact 600 owed by Alice.
    const bobEntries = await bob.query(api.friends.entries, {
      friendId: bobSideId,
      q: '',
      category: 'all',
      paidBy: '',
      sort: 'date',
      order: 'desc',
      limit: 20,
    })
    const bobMirror = bobEntries.items.find((e) => e.kind === 'expense' && e.currency === 'EUR')!
    await bob.mutation(api.friends.updateExpense, {
      entryId: bobMirror.id,
      description: 'Hotel',
      amountCents: 2400,
      currency: 'GBP',
      category: 'lodging',
      paidBy: 'me',
      split: 'exact',
      owedCents: 600,
      date: today(),
      receiptId: null,
    })
    expect(await readSummary(bobSideId)).toEqual({
      USD: { count: 1, totalCents: 4000, shareCents: 2000 },
      GBP: { count: 1, totalCents: 2400, shareCents: 1800 },
    })
    expect(await readSummary(aliceSideId)).toEqual({
      USD: { count: 1, totalCents: 4000, shareCents: 2000 },
      GBP: { count: 1, totalCents: 2400, shareCents: 600 },
    })

    // Alice deletes the GBP expense -> removed on both sides; restore brings both back.
    const trashId = await alice.mutation(api.friends.removeEntry, { entryId: aliceEurId })
    expect(await readSummary(aliceSideId)).toEqual({
      USD: { count: 1, totalCents: 4000, shareCents: 2000 },
    })
    expect(await readSummary(bobSideId)).toEqual({
      USD: { count: 1, totalCents: 4000, shareCents: 2000 },
    })
    await alice.mutation(api.trash.restore, { trashId: trashId! })
    expect(await readSummary(aliceSideId)).toEqual({
      USD: { count: 1, totalCents: 4000, shareCents: 2000 },
      GBP: { count: 1, totalCents: 2400, shareCents: 600 },
    })
    expect(await readSummary(bobSideId)).toEqual({
      USD: { count: 1, totalCents: 4000, shareCents: 2000 },
      GBP: { count: 1, totalCents: 2400, shareCents: 1800 },
    })

    // Unconfirmed payment added by Bob then rejected by Alice leaves expenseSummary untouched.
    await bob.mutation(api.friends.addPayment, {
      friendId: bobSideId,
      amountCents: 500,
      currency: 'USD',
      paidBy: 'me',
      date: today(),
    })
    const aliceEntries = await alice.query(api.friends.entries, {
      friendId: aliceSideId,
      q: '',
      category: 'all',
      paidBy: '',
      sort: 'date',
      order: 'desc',
      limit: 20,
    })
    const payment = aliceEntries.items.find((e) => e.kind === 'payment')!
    await alice.mutation(api.friends.answerPayment, { entryId: payment.id, confirm: false })
    expect(await readSummary(aliceSideId)).toEqual({
      USD: { count: 1, totalCents: 4000, shareCents: 2000 },
      GBP: { count: 1, totalCents: 2400, shareCents: 600 },
    })
    expect(await readSummary(bobSideId)).toEqual({
      USD: { count: 1, totalCents: 4000, shareCents: 2000 },
      GBP: { count: 1, totalCents: 2400, shareCents: 1800 },
    })
  })
})
