import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { billingCycle, dueDate } from '@settlr/shared/cards'
import { api } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { as, setup, type Backend } from './test.setup'

// Credit cards: expenses you paid with one add up to its next bill.

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

// Removing a card takes it off its expenses in scheduled mutations.
async function settle(t: Backend) {
  await t.finishAllScheduledFunctions(vi.runAllTimers)
}

// Bills on the 15th, due on the 5th (of the next month).
const regalia = {
  name: 'Regalia',
  last4: '4242',
  statementDay: 15,
  dueDay: 5,
  currency: 'INR' as const,
  limitCents: 100_000_00,
}
const TODAY = '2026-12-10'

const spend = (description: string, amountCents: number, date: string) => ({
  description,
  amountCents,
  currency: 'INR' as const,
  category: 'food' as const,
  date,
})

async function withCard(t: Backend) {
  const alice = as(t, 'Alice')
  const cardId = await alice.mutation(api.creditCards.create, regalia)
  return { alice, cardId }
}

async function linkedFriends(t: Backend) {
  const alice = as(t, 'Alice')
  const bob = as(t, 'Bob')
  const aliceSide = await alice.mutation(api.friends.create, {
    name: 'Bob',
    email: 'bob@example.com',
  })
  const { requests } = await bob.query(api.notifications.list, {})
  const bobSide = await bob.mutation(api.notifications.acceptRequest, {
    requestId: requests[0].id,
  })
  return { alice, bob, aliceSide, bobSide }
}

/** Alice's group Goa with Bob linked as m2, and a hotel she paid for. */
async function groupWithBob(alice: ReturnType<typeof as>, bobFriendId: Id<'friends'>) {
  const groupId = await alice.mutation(api.groups.create, {
    name: 'Goa',
    currency: 'INR',
    members: ['Bob'],
  })
  await alice.mutation(api.groups.update, {
    groupId,
    name: 'Goa',
    currency: 'INR',
    members: [
      { id: 'm1', name: 'Alice' },
      { id: 'm2', name: 'Bob', friendId: bobFriendId },
    ],
  })
  const hotel = {
    description: 'Hotel',
    amountCents: 20000,
    paidBy: 'm1',
    splitAmong: ['m1', 'm2'],
    category: 'lodging' as const,
    date: '2026-12-06',
  }
  return { groupId, hotel }
}

const nextBill = async (user: ReturnType<typeof as>, today = TODAY) =>
  (await user.query(api.creditCards.overview, { today }))[0]

describe('billing cycles', () => {
  test('run from the day after one statement to the next, due on the due day after it', () => {
    const card = { statementDay: 15, dueDay: 5 }
    expect(billingCycle('2026-12-10', card)).toEqual({
      start: '2026-11-16',
      end: '2026-12-15',
      due: '2027-01-05',
    })
    // The statement day itself is in the bill it generates.
    expect(billingCycle('2026-12-15', card).end).toBe('2026-12-15')
    expect(billingCycle('2026-12-16', card)).toMatchObject({ start: '2026-12-16', end: '2027-01-15' })
    expect(billingCycle('2026-12-10', card, -1)).toEqual({
      start: '2026-10-16',
      end: '2026-11-15',
      due: '2026-12-05',
    })
  })

  test('a day past the end of a short month falls on its last day', () => {
    const card = { statementDay: 31, dueDay: 20 }
    expect(billingCycle('2027-02-10', card)).toEqual({
      start: '2027-02-01',
      end: '2027-02-28',
      due: '2027-03-20',
    })
    expect(billingCycle('2027-03-05', card)).toMatchObject({ start: '2027-03-01', end: '2027-03-31' })
    // A due day after the statement day is in the same month.
    expect(dueDate('2026-12-03', 25)).toBe('2026-12-25')
  })
})

describe('cards', () => {
  test('add up the next bill from every expense you paid with them, not your share', async () => {
    const t = setup()
    const { alice, cardId } = await withCard(t)

    // Personal: in this cycle, in the last one, on the statement day, after it.
    await alice.mutation(api.personal.add, { ...spend('Lunch', 1000, '2026-12-01'), creditCardId: cardId })
    await alice.mutation(api.personal.add, { ...spend('Fuel', 3000, '2026-11-15'), creditCardId: cardId })
    await alice.mutation(api.personal.add, { ...spend('Books', 500, '2026-12-15'), creditCardId: cardId })
    await alice.mutation(api.personal.add, { ...spend('Later', 700, '2026-12-16'), creditCardId: cardId })
    // Paid with some other card, or in cash: not on it.
    await alice.mutation(api.personal.add, { ...spend('Cash', 900, '2026-12-02'), paymentMethod: 'card' })
    await alice.mutation(api.personal.add, { ...spend('Cash', 900, '2026-12-02'), paymentMethod: 'cash' })

    // With a friend: you paid it all, though half is theirs.
    const friendId = await alice.mutation(api.friends.create, { name: 'Sam' })
    await alice.mutation(api.friends.addExpense, {
      friendId,
      ...spend('Dinner', 4000, '2026-12-05'),
      paidBy: 'me',
      split: 'equal',
      creditCardId: cardId,
    })
    // In a group, in the group's currency.
    const groupId = await alice.mutation(api.groups.create, {
      name: 'Goa',
      currency: 'INR',
      members: ['Bob'],
    })
    await alice.mutation(api.groups.addExpense, {
      groupId,
      description: 'Hotel',
      amountCents: 20000,
      paidBy: 'm1',
      splitAmong: ['m1', 'm2'],
      category: 'lodging',
      date: '2026-12-06',
      creditCardId: cardId,
    })

    const card = await nextBill(alice)
    expect(card).toMatchObject({
      name: 'Regalia',
      last4: '4242',
      next: {
        start: '2026-11-16',
        end: '2026-12-15',
        due: '2027-01-05',
        totals: [{ currency: 'INR', cents: 1000 + 500 + 4000 + 20000 }],
        count: 4,
      },
      last: { end: '2026-11-15', due: '2026-12-05', totals: [{ currency: 'INR', cents: 3000 }], count: 1 },
    })

    const bill = await alice.query(api.creditCards.statement, { cardId, today: TODAY, offset: 0 })
    expect(bill!.items.map((i) => [i.description, i.source, i.amountCents])).toEqual([
      ['Books', 'personal', 500],
      ['Hotel', 'group', 20000],
      ['Dinner', 'friend', 4000],
      ['Lunch', 'personal', 1000],
    ])
    // Every expense on a card was paid by card.
    expect(bill!.items.every((i) => i.paymentMethod === 'card')).toBe(true)
    const after = await alice.query(api.creditCards.statement, { cardId, today: TODAY, offset: 1 })
    expect(after!.items.map((i) => i.description)).toEqual(['Later'])
  })

  test('follow edits, deletes and restores of their expenses', async () => {
    const t = setup()
    const { alice, cardId } = await withCard(t)
    const id = await alice.mutation(api.personal.add, {
      ...spend('Lunch', 1000, '2026-12-01'),
      creditCardId: cardId,
    })
    const total = async () => (await nextBill(alice)).next.totals[0]?.cents ?? 0
    expect(await total()).toBe(1000)
    expect((await alice.query(api.personal.expense, { id }))!).toMatchObject({
      paymentMethod: 'card',
      creditCardId: cardId,
    })

    // A new amount; an edit that leaves the card out (an older app) keeps it.
    await alice.mutation(api.personal.update, {
      expenseId: id,
      ...spend('Lunch', 1500, '2026-12-01'),
      receiptId: null,
    })
    expect(await total()).toBe(1500)
    // Moved to before the cycle: on the last bill instead.
    await alice.mutation(api.personal.update, {
      expenseId: id,
      ...spend('Lunch', 1500, '2026-11-10'),
      receiptId: null,
    })
    expect(await total()).toBe(0)
    expect((await nextBill(alice)).last.totals).toEqual([{ currency: 'INR', cents: 1500 }])
    await alice.mutation(api.personal.update, {
      expenseId: id,
      ...spend('Lunch', 1500, '2026-12-01'),
      receiptId: null,
    })

    // Paid in cash after all: off the card.
    await alice.mutation(api.personal.update, {
      expenseId: id,
      ...spend('Lunch', 1500, '2026-12-01'),
      receiptId: null,
      paymentMethod: 'cash',
    })
    expect(await total()).toBe(0)
    expect((await alice.query(api.personal.expense, { id }))!.creditCardId).toBeNull()

    // Back on it, then deleted and restored.
    await alice.mutation(api.personal.update, {
      expenseId: id,
      ...spend('Lunch', 1500, '2026-12-01'),
      receiptId: null,
      creditCardId: cardId,
    })
    const trashId = await alice.mutation(api.personal.remove, { expenseId: id })
    expect(await total()).toBe(0)
    await alice.mutation(api.trash.restore, { trashId })
    expect(await total()).toBe(1500)

    // null takes it off the card but keeps "card".
    const restored = (await alice.query(api.creditCards.statement, { cardId, today: TODAY, offset: 0 }))!
      .items[0].id as Id<'personalExpenses'>
    await alice.mutation(api.personal.update, {
      expenseId: restored,
      ...spend('Lunch', 1500, '2026-12-01'),
      receiptId: null,
      creditCardId: null,
    })
    expect(await total()).toBe(0)
    expect((await alice.query(api.personal.expense, { id: restored }))!.paymentMethod).toBe('card')
  })

  test('only count expenses you paid', async () => {
    const t = setup()
    const { alice, cardId } = await withCard(t)
    const friendId = await alice.mutation(api.friends.create, { name: 'Sam' })
    await expect(
      alice.mutation(api.friends.addExpense, {
        friendId,
        ...spend('Dinner', 4000, '2026-12-05'),
        paidBy: 'friend',
        split: 'equal',
        creditCardId: cardId,
      }),
    ).rejects.toThrow('Only whoever paid')
    const groupId = await alice.mutation(api.groups.create, {
      name: 'Goa',
      currency: 'INR',
      members: ['Bob'],
    })
    await expect(
      alice.mutation(api.groups.addExpense, {
        groupId,
        description: 'Hotel',
        amountCents: 20000,
        paidBy: 'm2',
        splitAmong: ['m1', 'm2'],
        category: 'lodging',
        date: '2026-12-06',
        creditCardId: cardId,
      }),
    ).rejects.toThrow('Only whoever paid')

    // Paid, then changed to the friend having paid: off the card.
    const entryId = await alice.mutation(api.friends.addExpense, {
      friendId,
      ...spend('Dinner', 4000, '2026-12-05'),
      paidBy: 'me',
      split: 'equal',
      creditCardId: cardId,
    })
    expect((await nextBill(alice)).next.count).toBe(1)
    await alice.mutation(api.friends.updateExpense, {
      entryId,
      ...spend('Dinner', 4000, '2026-12-05'),
      paidBy: 'friend',
      split: 'equal',
      receiptId: null,
    })
    expect((await nextBill(alice)).next.count).toBe(0)
  })

  test('a linked friend never gets your card, and their edits keep it on yours', async () => {
    const t = setup()
    const { alice, bob, aliceSide, bobSide } = await linkedFriends(t)
    const cardId = await alice.mutation(api.creditCards.create, regalia)
    const entryId = await alice.mutation(api.friends.addExpense, {
      friendId: aliceSide,
      ...spend('Dinner', 4000, '2026-12-05'),
      paidBy: 'me',
      split: 'equal',
      creditCardId: cardId,
    })
    const bobEntries = await bob.query(api.friends.entries, {
      friendId: bobSide,
      q: '',
      category: 'all',
      paidBy: '',
      sort: 'date',
      order: 'desc',
      limit: 10,
    })
    const twin = bobEntries.items[0]
    expect(twin).toMatchObject({ paidBy: 'friend', paymentMethod: 'card' })
    expect('creditCardId' in twin && twin.creditCardId).toBeFalsy()

    // Bob changes the amount: still on Alice's card, at the new amount.
    await bob.mutation(api.friends.updateExpense, {
      entryId: twin.id,
      ...spend('Dinner', 5000, '2026-12-05'),
      paidBy: 'friend',
      split: 'equal',
      receiptId: null,
    })
    expect((await nextBill(alice)).next.totals).toEqual([{ currency: 'INR', cents: 5000 }])
    // Bob can't read or use Alice's card.
    await expect(
      bob.mutation(api.friends.updateExpense, {
        entryId: twin.id,
        ...spend('Dinner', 5000, '2026-12-05'),
        paidBy: 'me',
        split: 'equal',
        receiptId: null,
        creditCardId: cardId,
      }),
    ).rejects.toThrow('That card doesn’t exist')
    // Bob says he paid it: off Alice's card.
    await bob.mutation(api.friends.updateExpense, {
      entryId: twin.id,
      ...spend('Dinner', 5000, '2026-12-05'),
      paidBy: 'me',
      split: 'equal',
      receiptId: null,
    })
    expect((await nextBill(alice)).next.count).toBe(0)
    void entryId
  })

  test('in a group, the payer’s card is theirs: others’ edits keep it and can’t see it', async () => {
    const t = setup()
    const { alice, bob, aliceSide } = await linkedFriends(t)
    const cardId = await alice.mutation(api.creditCards.create, regalia)
    const groupId = await alice.mutation(api.groups.create, {
      name: 'Goa',
      currency: 'INR',
      members: ['Bob'],
    })
    await alice.mutation(api.groups.update, {
      groupId,
      name: 'Goa',
      currency: 'INR',
      members: [
        { id: 'm1', name: 'Alice' },
        { id: 'm2', name: 'Bob', friendId: aliceSide },
      ],
    })
    const hotel = {
      description: 'Hotel',
      amountCents: 20000,
      paidBy: 'm1',
      splitAmong: ['m1', 'm2'],
      category: 'lodging' as const,
      date: '2026-12-06',
    }
    const expenseId = await alice.mutation(api.groups.addExpense, {
      groupId,
      ...hotel,
      creditCardId: cardId,
    })
    expect(await alice.query(api.groups.expense, { groupId, expenseId })).toMatchObject({
      creditCardId: cardId,
    })
    expect(await bob.query(api.groups.expense, { groupId, expenseId })).toMatchObject({
      paymentMethod: 'card',
      creditCardId: null,
    })

    // Bob edits it (his form sends no card of his): it stays on Alice's.
    await bob.mutation(api.groups.updateExpense, {
      expenseId,
      ...hotel,
      amountCents: 24000,
      receiptId: null,
      paymentMethod: 'card',
      creditCardId: null,
    })
    expect((await nextBill(alice)).next.totals).toEqual([{ currency: 'INR', cents: 24000 }])
    // Bob makes himself the payer: it's off Alice's card.
    await bob.mutation(api.groups.updateExpense, {
      expenseId,
      ...hotel,
      paidBy: 'm2',
      receiptId: null,
    })
    expect((await nextBill(alice)).next.count).toBe(0)
    // And Alice paying again doesn't put it back on her card by itself.
    await alice.mutation(api.groups.updateExpense, { expenseId, ...hotel, receiptId: null })
    expect((await nextBill(alice)).next.count).toBe(0)
  })

  test('when the payer stays the same, nobody else can take an expense off their card', async () => {
    const t = setup()
    const { alice, bob, aliceSide } = await linkedFriends(t)
    const cardId = await alice.mutation(api.creditCards.create, regalia)
    await alice.mutation(api.friends.addExpense, {
      friendId: aliceSide,
      ...spend('Dinner', 4000, '2026-12-05'),
      paidBy: 'me',
      split: 'equal',
      creditCardId: cardId,
    })
    const twin = await t.run(
      async (ctx) => (await ctx.db.query('friendEntries').collect()).find((e) => e.kind === 'expense' && e.paidBy === 'friend')!,
    )
    const dinner = {
      entryId: twin._id,
      ...spend('Dinner', 4000, '2026-12-05'),
      paidBy: 'friend' as const,
      split: 'equal' as const,
      receiptId: null,
    }
    await expect(
      bob.mutation(api.friends.updateExpense, { ...dinner, paymentMethod: 'cash' }),
    ).rejects.toThrow('on their credit card')
    await expect(
      bob.mutation(api.friends.updateExpense, { ...dinner, paymentMethod: null }),
    ).rejects.toThrow('on their credit card')
    expect((await nextBill(alice)).next.count).toBe(1)

    const { groupId, hotel } = await groupWithBob(alice, aliceSide)
    const expenseId = await alice.mutation(api.groups.addExpense, {
      groupId,
      ...hotel,
      creditCardId: cardId,
    })
    const edit = { expenseId, ...hotel, receiptId: null }
    await expect(
      bob.mutation(api.groups.updateExpense, { ...edit, paymentMethod: 'upi' }),
    ).rejects.toThrow('on their credit card')
    expect((await nextBill(alice)).next.count).toBe(2)
    // Alice can, and then it's anyone's to note.
    await alice.mutation(api.groups.updateExpense, { ...edit, paymentMethod: 'cash' })
    await bob.mutation(api.groups.updateExpense, { ...edit, paymentMethod: 'upi' })
    expect((await nextBill(alice)).next.count).toBe(1)
  })

  test('someone unlinked from a group stops seeing it, and their card isn’t passed on', async () => {
    const t = setup()
    const { alice, bob, aliceSide } = await linkedFriends(t)
    const carol = as(t, 'Carol')
    const carolFriend = await alice.mutation(api.friends.create, {
      name: 'Carol',
      email: 'carol@example.com',
    })
    const { requests } = await carol.query(api.notifications.list, {})
    await carol.mutation(api.notifications.acceptRequest, { requestId: requests[0].id })

    const { groupId, hotel } = await groupWithBob(alice, aliceSide)
    const bobCard = await bob.mutation(api.creditCards.create, regalia)
    const byBob = { ...hotel, paidBy: 'm2' }
    const add = () => bob.mutation(api.groups.addExpense, { groupId, ...byBob, creditCardId: bobCard })
    const expenseId = await add()
    const trashId = await alice.mutation(api.groups.removeExpense, { expenseId: await add() })
    expect((await nextBill(bob)).next.count).toBe(1)

    // Alice gives Bob's place in the group to Carol.
    await alice.mutation(api.groups.update, {
      groupId,
      name: 'Goa',
      currency: 'INR',
      members: [
        { id: 'm1', name: 'Alice' },
        { id: 'm2', name: 'Carol', friendId: carolFriend },
      ],
    })
    // Bob isn't in the group: none of it shows on his card.
    expect((await nextBill(bob)).next).toMatchObject({ count: 0, totals: [] })
    const bill = await bob.query(api.creditCards.statement, { cardId: bobCard, today: TODAY, offset: 0 })
    expect(bill!.items).toEqual([])
    // Carol never sees Bob's card, and can edit the expense.
    const list = () =>
      carol.query(api.groups.expenses, {
        groupId,
        q: '',
        category: 'all',
        paidBy: '',
        sort: 'date',
        order: 'desc',
        limit: 10,
      })
    expect((await list()).items.map((e) => e.creditCardId)).toEqual([null])
    expect(await carol.query(api.groups.expense, { groupId, expenseId })).toMatchObject({
      creditCardId: null,
    })
    await alice.mutation(api.groups.updateExpense, {
      expenseId,
      ...byBob,
      receiptId: null,
      paymentMethod: 'cash',
    })
    // Nor does one restored from the trash come back on Bob's card.
    await alice.mutation(api.trash.restore, { trashId })
    const cards = await t.run(async (ctx) =>
      (await ctx.db.query('groupExpenses').collect()).map((e) => e.creditCardId ?? null),
    )
    expect(cards).toEqual([null, null])
  })

  test('next bills for the Spending tab match the cards page', async () => {
    const t = setup()
    const { alice, cardId } = await withCard(t)
    expect(await as(t, 'Mallory').query(api.creditCards.nextBills, { today: TODAY })).toEqual({
      cards: 0,
      totals: [],
    })
    const amex = await alice.mutation(api.creditCards.create, { ...regalia, name: 'Amex', statementDay: 1 })
    // On Regalia's next bill, on its last one, and on Amex's next bill.
    await alice.mutation(api.personal.add, { ...spend('Lunch', 1000, '2026-12-01'), creditCardId: cardId })
    await alice.mutation(api.personal.add, { ...spend('Fuel', 3000, '2026-11-15'), creditCardId: cardId })
    await alice.mutation(api.personal.add, { ...spend('Books', 500, '2026-12-02'), creditCardId: amex })
    expect(await alice.query(api.creditCards.nextBills, { today: TODAY })).toEqual({
      cards: 2,
      totals: [{ currency: 'INR', cents: 1500 }],
    })
  })

  test('are checked, and someone else’s are unreadable and unchangeable', async () => {
    const t = setup()
    const { alice, cardId } = await withCard(t)
    const mallory = as(t, 'Mallory')
    await expect(alice.mutation(api.creditCards.create, { ...regalia, statementDay: 32 })).rejects.toThrow(
      'day of the month',
    )
    await expect(alice.mutation(api.creditCards.create, { ...regalia, last4: '42' })).rejects.toThrow(
      'last 4 digits',
    )
    await expect(alice.mutation(api.creditCards.create, { ...regalia, name: ' ' })).rejects.toThrow()
    // A limit of 0 is refused, not read as "no limit".
    await expect(
      alice.mutation(api.creditCards.create, { ...regalia, name: 'Zero', limitCents: 0 }),
    ).rejects.toThrow('greater than zero')
    await expect(alice.mutation(api.creditCards.create, regalia)).rejects.toThrow('already have a card')
    // Same name, other digits: fine.
    await alice.mutation(api.creditCards.create, { ...regalia, last4: '1111', limitCents: null })

    expect(await mallory.query(api.creditCards.overview, { today: TODAY })).toEqual([])
    expect(await mallory.query(api.creditCards.mine, {})).toEqual([])
    expect(await mallory.query(api.creditCards.statement, { cardId, today: TODAY, offset: 0 })).toBeNull()
    await expect(mallory.mutation(api.creditCards.update, { cardId, ...regalia })).rejects.toThrow(
      'doesn’t exist',
    )
    await expect(mallory.mutation(api.creditCards.remove, { cardId })).rejects.toThrow('doesn’t exist')
    await expect(
      mallory.mutation(api.personal.add, { ...spend('Mine', 100, TODAY), creditCardId: cardId }),
    ).rejects.toThrow('doesn’t exist')
    await expect(
      alice.query(api.creditCards.statement, { cardId, today: TODAY, offset: 99 }),
    ).rejects.toThrow('out of range')

    await alice.mutation(api.creditCards.update, { cardId, ...regalia, name: 'Regalia Gold', statementDay: 1 })
    expect(await alice.query(api.creditCards.mine, {})).toMatchObject([
      { name: 'Regalia', last4: '1111', limitCents: null },
      { name: 'Regalia Gold', statementDay: 1 },
    ])
  })

  test('removing one takes it off its expenses, which stay paid by card', async () => {
    const t = setup()
    const { alice, cardId } = await withCard(t)
    const id = await alice.mutation(api.personal.add, {
      ...spend('Lunch', 1000, '2026-12-01'),
      creditCardId: cardId,
    })
    const trashId = await alice.mutation(api.personal.remove, { expenseId: id })
    const other = await alice.mutation(api.personal.add, {
      ...spend('Fuel', 2000, '2026-12-02'),
      creditCardId: cardId,
    })
    await alice.mutation(api.creditCards.remove, { cardId })
    await settle(t)
    expect(await alice.query(api.creditCards.overview, { today: TODAY })).toEqual([])
    expect(await alice.query(api.personal.expense, { id: other })).toMatchObject({
      paymentMethod: 'card',
      creditCardId: null,
    })
    // A trashed expense comes back without the card.
    await alice.mutation(api.trash.restore, { trashId })
    const month = await alice.query(api.personal.month, { month: '2026-12' })
    expect(month.items.find((i) => i.description === 'Lunch')).toMatchObject({
      paymentMethod: 'card',
      creditCardId: null,
    })
  })
})
