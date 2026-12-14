import { describe, expect, test } from 'vitest'

import { api, internal } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { as, givePro, setup, today, type Backend } from './test.setup'

// How an expense or settle-up payment was paid: cash, UPI or a credit card.

const lunch = {
  description: 'Lunch',
  amountCents: 1200,
  currency: 'INR' as const,
  category: 'food' as const,
  date: today(),
}

const filters = {
  q: '',
  category: 'all',
  sort: 'date' as const,
  order: 'desc' as const,
  limit: 20,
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

describe('personal expenses', () => {
  test('keep their method through edits, a clear, and the trash', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const id = await alice.mutation(api.personal.add, { ...lunch, paymentMethod: 'upi' })
    const view = () => alice.query(api.personal.expense, { id })
    expect((await view())!.paymentMethod).toBe('upi')

    // An edit that doesn't send it (an older Android release) keeps it.
    await alice.mutation(api.personal.update, {
      expenseId: id,
      ...lunch,
      amountCents: 1500,
      receiptId: null,
    })
    expect(await view()).toMatchObject({ amountCents: 1500, paymentMethod: 'upi' })

    await alice.mutation(api.personal.update, {
      expenseId: id,
      ...lunch,
      receiptId: null,
      paymentMethod: 'card',
    })
    expect((await view())!.paymentMethod).toBe('card')

    // Deleting and restoring brings it back as it was.
    const trashId = await alice.mutation(api.personal.remove, { expenseId: id })
    await alice.mutation(api.trash.restore, { trashId })
    const month = await alice.query(api.personal.month, { month: lunch.date.slice(0, 7) })
    expect(month.items).toMatchObject([{ description: 'Lunch', paymentMethod: 'card' }])

    // null clears it.
    const restored = month.items[0].id
    await alice.mutation(api.personal.update, {
      expenseId: restored,
      ...lunch,
      receiptId: null,
      paymentMethod: null,
    })
    expect((await alice.query(api.personal.expense, { id: restored }))!.paymentMethod).toBeNull()
  })

  test('an expense without one reads as null, and other values are refused', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const id = await alice.mutation(api.personal.add, lunch)
    expect((await alice.query(api.personal.expense, { id }))!.paymentMethod).toBeNull()
    await expect(
      alice.mutation(api.personal.add, {
        ...lunch,
        // @ts-expect-error not a payment method
        paymentMethod: 'cheque',
      }),
    ).rejects.toThrow()
  })

  test('someone else can neither read nor change it', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const mallory = as(t, 'Mallory')
    const id = await alice.mutation(api.personal.add, { ...lunch, paymentMethod: 'cash' })
    expect(await mallory.query(api.personal.expense, { id })).toBeNull()
    await expect(
      mallory.mutation(api.personal.update, {
        expenseId: id,
        ...lunch,
        receiptId: null,
        paymentMethod: 'card',
      }),
    ).rejects.toThrow('doesn’t exist')
    expect((await alice.query(api.personal.expense, { id }))!.paymentMethod).toBe('cash')
  })
})

describe('with a friend', () => {
  test('a linked friend sees the same method on expenses and payments, and edits keep it', async () => {
    const t = setup()
    const { alice, bob, aliceSide, bobSide } = await linkedFriends(t)
    const expenseId = await alice.mutation(api.friends.addExpense, {
      friendId: aliceSide,
      ...lunch,
      paidBy: 'me',
      split: 'equal',
      paymentMethod: 'card',
    })
    await alice.mutation(api.friends.addPayment, {
      friendId: aliceSide,
      amountCents: 300,
      currency: 'INR',
      paidBy: 'friend',
      date: today(),
      paymentMethod: 'upi',
    })
    const ledger = async (who: typeof alice, friendId: Id<'friends'>) =>
      (await who.query(api.friends.entries, { friendId, paidBy: '', ...filters })).items.map(
        (e) => [e.kind, e.paymentMethod],
      )
    expect(await ledger(alice, aliceSide)).toEqual(
      expect.arrayContaining([
        ['expense', 'card'],
        ['payment', 'upi'],
      ]),
    )
    expect(await ledger(bob, bobSide)).toEqual(
      expect.arrayContaining([
        ['expense', 'card'],
        ['payment', 'upi'],
      ]),
    )

    // Alice edits without sending it: both sides keep it.
    await alice.mutation(api.friends.updateExpense, {
      entryId: expenseId,
      ...lunch,
      amountCents: 1600,
      paidBy: 'me',
      split: 'equal',
      receiptId: null,
    })
    const bobView = (await bob.query(api.friends.entries, { friendId: bobSide, paidBy: '', ...filters }))
      .items.find((e) => e.kind === 'expense')!
    expect(bobView).toMatchObject({ amountCents: 1600, paymentMethod: 'card' })

    // Bob changes it to cash from his side: Alice sees that too.
    await bob.mutation(api.friends.updateExpense, {
      entryId: bobView.id,
      ...lunch,
      amountCents: 1600,
      paidBy: 'friend',
      split: 'equal',
      receiptId: null,
      paymentMethod: 'cash',
    })
    const aliceView = await alice.query(api.friends.entry, {
      friendId: aliceSide,
      entryId: expenseId,
    })
    expect(aliceView).toMatchObject({ paidBy: 'me', paymentMethod: 'cash' })
    // The balances are unchanged by it: Bob owes half of 16.
    expect((await alice.query(api.friends.get, { friendId: aliceSide }))!.balances).toEqual({
      INR: 800 - 300,
    })
  })

  test('editing a payment keeps its method unless a new one is sent', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const friendId = await alice.mutation(api.friends.create, { name: 'Sam' })
    await alice.mutation(api.friends.addPayment, {
      friendId,
      amountCents: 500,
      currency: 'INR',
      paidBy: 'me',
      date: today(),
      paymentMethod: 'cash',
    })
    const payment = async () =>
      (await alice.query(api.friends.entries, { friendId, paidBy: '', ...filters })).items[0]
    const entryId = (await payment()).id
    await alice.mutation(api.friends.updatePayment, {
      entryId,
      amountCents: 600,
      currency: 'INR',
      paidBy: 'me',
      date: today(),
    })
    expect(await payment()).toMatchObject({ amountCents: 600, paymentMethod: 'cash' })
    await alice.mutation(api.friends.updatePayment, {
      entryId,
      amountCents: 600,
      currency: 'INR',
      paidBy: 'me',
      date: today(),
      paymentMethod: 'upi',
    })
    expect((await payment()).paymentMethod).toBe('upi')
  })
})

describe('in a group', () => {
  test('expenses and payments carry it, through edits and the trash', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const groupId = await alice.mutation(api.groups.create, {
      name: 'Goa',
      currency: 'INR',
      members: ['Bob'],
    })
    const expense = {
      description: 'Taxi',
      amountCents: 2000,
      paidBy: 'm1',
      splitAmong: ['m1', 'm2'],
      category: 'transport' as const,
      date: today(),
    }
    const expenseId = await alice.mutation(api.groups.addExpense, {
      groupId,
      ...expense,
      paymentMethod: 'upi',
    })
    await alice.mutation(api.groups.addPayment, {
      groupId,
      from: 'm2',
      to: 'm1',
      amountCents: 1000,
      date: today(),
      paymentMethod: 'cash',
    })
    const one = () => alice.query(api.groups.expense, { groupId, expenseId })
    expect((await one())!.paymentMethod).toBe('upi')
    expect(await alice.query(api.groups.payments, { groupId })).toMatchObject([
      { amountCents: 1000, paymentMethod: 'cash' },
    ])

    await alice.mutation(api.groups.updateExpense, { expenseId, ...expense, receiptId: null })
    expect((await one())!.paymentMethod).toBe('upi')
    await alice.mutation(api.groups.updateExpense, {
      expenseId,
      ...expense,
      receiptId: null,
      paymentMethod: 'card',
    })
    expect((await one())!.paymentMethod).toBe('card')

    const trashId = await alice.mutation(api.groups.removeExpense, { expenseId })
    await alice.mutation(api.trash.restore, { trashId })
    const list = await alice.query(api.groups.expenses, { groupId, paidBy: '', ...filters })
    expect(list.items).toMatchObject([{ description: 'Taxi', paymentMethod: 'card' }])
    // Who owes whom doesn't depend on it: Bob owed 10 and paid it.
    const group = await alice.query(api.groups.get, { groupId })
    expect(group!.members.map((m) => m.netCents)).toEqual([0, 0])
  })

  test('someone outside the group can’t record or edit one', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const mallory = as(t, 'Mallory')
    const groupId = await alice.mutation(api.groups.create, {
      name: 'Goa',
      currency: 'INR',
      members: ['Bob'],
    })
    const expenseId = await alice.mutation(api.groups.addExpense, {
      groupId,
      description: 'Taxi',
      amountCents: 2000,
      paidBy: 'm1',
      splitAmong: ['m1', 'm2'],
      category: 'transport',
      date: today(),
      paymentMethod: 'cash',
    })
    await expect(
      mallory.mutation(api.groups.updateExpense, {
        expenseId,
        description: 'Taxi',
        amountCents: 2000,
        paidBy: 'm1',
        splitAmong: ['m1', 'm2'],
        category: 'transport',
        date: today(),
        receiptId: null,
        paymentMethod: 'card',
      }),
    ).rejects.toThrow()
    await expect(
      mallory.mutation(api.groups.addPayment, {
        groupId,
        from: 'm2',
        to: 'm1',
        amountCents: 100,
        date: today(),
        paymentMethod: 'upi',
      }),
    ).rejects.toThrow()
    expect(await mallory.query(api.groups.expense, { groupId, expenseId })).toBeNull()
    expect((await alice.query(api.groups.expense, { groupId, expenseId }))!.paymentMethod).toBe(
      'cash',
    )
  })
})

test('a repeating expense copies its method onto each one it adds', async () => {
  const t = setup()
  await t.run(async (ctx) => {
    await ctx.db.insert('recurring', {
      userId: 'test|alice',
      userName: 'Alice',
      kind: 'personal',
      description: 'Netflix',
      amountCents: 64900,
      currency: 'INR',
      category: 'subscriptions',
      paymentMethod: 'card',
      frequency: 'monthly',
      anchorDay: Number(today().slice(8, 10)),
      nextDate: today(),
      paused: false,
    })
  })
  await t.mutation(internal.recurring.processDue, {})
  const month = await as(t, 'Alice').query(api.personal.month, { month: today().slice(0, 7) })
  expect(month.items).toMatchObject([{ description: 'Netflix', paymentMethod: 'card' }])
  expect((await as(t, 'Alice').query(api.recurring.list, {}))[0].paymentMethod).toBe('card')
})

test('all expenses and the CSV export show how each was paid', async () => {
  const t = setup()
  const alice = as(t, 'Alice')
  await alice.mutation(api.personal.add, { ...lunch, paymentMethod: 'upi' })
  const friendId = await alice.mutation(api.friends.create, { name: 'Sam' })
  await alice.mutation(api.friends.addExpense, {
    friendId,
    ...lunch,
    description: 'Movie',
    paidBy: 'me',
    split: 'equal',
  })
  await alice.mutation(api.friends.addPayment, {
    friendId,
    amountCents: 600,
    currency: 'INR',
    paidBy: 'friend',
    date: today(),
    paymentMethod: 'cash',
  })

  const month = await alice.query(api.expenses.month, {
    month: today().slice(0, 7),
    source: 'all',
    ...filters,
  })
  expect(
    Object.fromEntries(month.items.map((i) => [i.description, i.paymentMethod])),
  ).toEqual({ Lunch: 'upi', Movie: null })

  const { rows } = await alice.query(api.exports.range, { from: today(), to: today() })
  expect(
    rows.map((r) => [r.type, r.description, r.paymentMethod]).sort(),
  ).toEqual(
    [
      ['expense', 'Lunch', 'UPI'],
      ['expense', 'Movie', ''],
      ['payment', 'Payment', 'Cash'],
    ].sort(),
  )
})

test('null clears it on both sides of a linked friendship, and a friend expense survives the trash', async () => {
  const t = setup()
  const { alice, bob, aliceSide, bobSide } = await linkedFriends(t)
  const entryId = await alice.mutation(api.friends.addExpense, {
    friendId: aliceSide,
    ...lunch,
    paidBy: 'me',
    split: 'equal',
    paymentMethod: 'upi',
  })
  const bobsExpense = async () =>
    (await bob.query(api.friends.entries, { friendId: bobSide, paidBy: '', ...filters })).items[0]

  const trashId = await alice.mutation(api.friends.removeEntry, { entryId })
  await alice.mutation(api.trash.restore, { trashId: trashId! })
  const restored = (
    await alice.query(api.friends.entries, { friendId: aliceSide, paidBy: '', ...filters })
  ).items[0]
  expect(restored.paymentMethod).toBe('upi')
  expect((await bobsExpense()).paymentMethod).toBe('upi')

  await alice.mutation(api.friends.updateExpense, {
    entryId: restored.id,
    ...lunch,
    paidBy: 'me',
    split: 'equal',
    receiptId: null,
    paymentMethod: null,
  })
  expect((await bobsExpense()).paymentMethod).toBeNull()
})

test('a group expense clears with null, and its export rows carry the method', async () => {
  const t = setup()
  const alice = as(t, 'Alice')
  const groupId = await alice.mutation(api.groups.create, {
    name: 'Goa',
    currency: 'INR',
    members: ['Bob'],
  })
  const expense = {
    description: 'Taxi',
    amountCents: 2000,
    paidBy: 'm1',
    splitAmong: ['m1', 'm2'],
    category: 'transport' as const,
    date: today(),
  }
  const expenseId = await alice.mutation(api.groups.addExpense, {
    groupId,
    ...expense,
    paymentMethod: 'card',
  })
  await alice.mutation(api.groups.addPayment, {
    groupId,
    from: 'm2',
    to: 'm1',
    amountCents: 500,
    date: today(),
    paymentMethod: 'upi',
  })
  const { rows } = await alice.query(api.exports.range, { from: today(), to: today(), groupId })
  expect(rows.map((r) => [r.type, r.paymentMethod]).sort()).toEqual([
    ['expense', 'Credit card'],
    ['payment', 'UPI'],
  ])

  await alice.mutation(api.groups.updateExpense, {
    expenseId,
    ...expense,
    receiptId: null,
    paymentMethod: null,
  })
  expect((await alice.query(api.groups.expense, { groupId, expenseId }))!.paymentMethod).toBeNull()
})

test('a repeating group expense set up with a method adds expenses with it', async () => {
  const t = setup()
  await givePro(t, 'Alice')
  const alice = as(t, 'Alice')
  const groupId = await alice.mutation(api.groups.create, {
    name: 'Flat',
    currency: 'INR',
    members: ['Bob'],
  })
  await alice.mutation(api.recurring.create, {
    kind: 'group',
    groupId,
    description: 'Wifi',
    amountCents: 99900,
    currency: 'INR',
    category: 'utilities',
    paidBy: 'm1',
    splitAmong: ['m1', 'm2'],
    paymentMethod: 'upi',
    frequency: 'monthly',
    startDate: today(),
  })
  await t.mutation(internal.recurring.processDue, {})
  const list = await alice.query(api.groups.expenses, { groupId, paidBy: '', ...filters })
  expect(list.items).toMatchObject([{ description: 'Wifi', paymentMethod: 'upi' }])
})
