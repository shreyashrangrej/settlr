import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { parseBalanceToCents } from '@settlr/shared/banks'
import { api, internal } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { as, givePro, setup, today, type Backend } from './test.setup'

// Bank accounts: what you pay by UPI from one comes off its balance, and
// changing or deleting it moves the balance with it.

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

type User = ReturnType<typeof as>

async function settle(t: Backend) {
  await t.finishAllScheduledFunctions(vi.runAllTimers)
}

const hdfc = { name: 'HDFC', last4: '1234', currency: 'INR' as const, balanceCents: 10_000_00 }

const spend = (description: string, amountCents: number, more = {}) => ({
  description,
  amountCents,
  currency: 'INR' as const,
  category: 'food' as const,
  date: '2026-12-01',
  ...more,
})

const addBank = (user: User, more = {}) => user.mutation(api.banks.create, { ...hdfc, ...more })

const balanceOf = async (user: User, bankId: Id<'bankAccounts'>) =>
  (await user.query(api.banks.mine, {})).find((b) => b.id === bankId)?.balanceCents

const paidFromBank = async (user: User, bankId: string) =>
  (await user.query(api.banks.activity, { bankId, limit: 50 }))!.items.map((i) => [
    i.description,
    i.cents,
  ])

async function linkedFriends(t: Backend) {
  const alice = as(t, 'Alice')
  const bob = as(t, 'Bob')
  const aliceSide = await alice.mutation(api.friends.create, { name: 'Bob', email: 'bob@example.com' })
  const { requests } = await bob.query(api.notifications.list, {})
  const bobSide = await bob.mutation(api.notifications.acceptRequest, { requestId: requests[0].id })
  return { alice, bob, aliceSide, bobSide }
}

/** Alice's group with Bob linked as m2. */
async function groupWithBob(alice: User, friendId: Id<'friends'>, currency: 'INR' | 'USD' = 'INR') {
  const groupId = await alice.mutation(api.groups.create, { name: 'Goa', currency, members: ['Bob'] })
  await alice.mutation(api.groups.update, {
    groupId,
    name: 'Goa',
    currency,
    members: [
      { id: 'm1', name: 'Alice' },
      { id: 'm2', name: 'Bob', friendId },
    ],
  })
  return groupId
}

const hotel = {
  description: 'Hotel',
  amountCents: 2000_00,
  paidBy: 'm1',
  splitAmong: ['m1', 'm2'],
  category: 'lodging' as const,
  date: '2026-12-06',
}

const ledgerRow = async (user: User, friendId: Id<'friends'>) =>
  (
    await user.query(api.friends.entries, {
      friendId,
      q: '',
      category: 'all',
      paidBy: '',
      sort: 'date',
      order: 'desc',
      limit: 50,
    })
  ).items[0]

describe('accounts', () => {
  test('are added, renamed, given a new balance, and are only yours', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const mallory = as(t, 'Mallory')
    const bankId = await addBank(alice)
    expect(await alice.query(api.banks.mine, {})).toEqual([{ id: bankId, ...hdfc }])

    // Renaming leaves the balance alone; a new one can be zero or overdrawn.
    await alice.mutation(api.banks.update, { bankId, name: 'HDFC Salary', last4: '' })
    expect(await alice.query(api.banks.mine, {})).toMatchObject([
      { name: 'HDFC Salary', last4: null, balanceCents: 10_000_00 },
    ])
    for (const balanceCents of [0, -500_00, 25_000_000_00]) {
      await alice.mutation(api.banks.update, { bankId, name: 'HDFC', balanceCents })
      expect(await balanceOf(alice, bankId)).toBe(balanceCents)
    }

    expect(await mallory.query(api.banks.mine, {})).toEqual([])
    expect(await mallory.query(api.banks.activity, { bankId, limit: 50 })).toBeNull()
    expect(await alice.query(api.banks.activity, { bankId: 'nope', limit: 50 })).toBeNull()
    await expect(
      mallory.mutation(api.banks.update, { bankId, name: 'Mine now', balanceCents: 0 }),
    ).rejects.toThrow('doesn’t exist')
    await expect(mallory.mutation(api.banks.remove, { bankId })).rejects.toThrow('doesn’t exist')
    await expect(
      mallory.mutation(api.personal.add, spend('Theft', 1, { bankAccountId: bankId })),
    ).rejects.toThrow('doesn’t exist')
    await expect(t.query(api.banks.mine, {})).rejects.toThrow()
  })

  test('refuse bad input', async () => {
    const alice = as(setup(), 'Alice')
    await addBank(alice)
    await expect(addBank(alice, { name: ' hdfc ' })).rejects.toThrow('already have')
    // Two accounts at one bank differ by their digits.
    await addBank(alice, { last4: '9999' })
    await expect(addBank(alice, { name: ' ' })).rejects.toThrow('can’t be empty')
    await expect(addBank(alice, { last4: '12' })).rejects.toThrow('last 4 digits')
    for (const balanceCents of [1.5, NaN, Infinity, 1e15]) {
      await expect(addBank(alice, { name: 'SBI', balanceCents })).rejects.toThrow('valid balance')
    }
    for (let i = 2; i < 20; i++) await addBank(alice, { name: `Bank ${i}` })
    await expect(addBank(alice, { name: 'One more' })).rejects.toThrow('up to 20')
  })

  test('a typed balance can be zero or below, unlike an amount', () => {
    expect(parseBalanceToCents('12,500.5')).toBe(1250050)
    expect(parseBalanceToCents('0')).toBe(0)
    expect(Object.is(parseBalanceToCents('-0'), 0)).toBe(true)
    expect(parseBalanceToCents('-250')).toBe(-25000)
    expect(parseBalanceToCents('1.15')).toBe(115)
    for (const bad of ['', '-', 'abc', '1.234', '1-2']) expect(parseBalanceToCents(bad)).toBeNull()
  })
})

describe('personal expenses', () => {
  test('come off the balance; editing, deleting and restoring move it', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const bankId = await addBank(alice)
    const sbi = await addBank(alice, { name: 'SBI', balanceCents: 100_00 })

    // Picking a bank makes it UPI.
    const expenseId = await alice.mutation(api.personal.add, spend('Lunch', 250_00, { bankAccountId: bankId }))
    expect(await alice.query(api.personal.expense, { id: expenseId })).toMatchObject({
      paymentMethod: 'upi',
      bankAccountId: bankId,
    })
    expect(await balanceOf(alice, bankId)).toBe(9_750_00)
    expect(await paidFromBank(alice, bankId)).toEqual([['Lunch', 250_00]])

    const edit = (more: object) =>
      alice.mutation(api.personal.update, { expenseId, ...spend('Lunch', 300_00), receiptId: null, ...more })
    // Left out (older apps, the assistant), it stays, for the new amount.
    await edit({})
    expect(await balanceOf(alice, bankId)).toBe(9_700_00)
    // To another bank, which may go below zero.
    await edit({ bankAccountId: sbi })
    expect(await balanceOf(alice, bankId)).toBe(10_000_00)
    expect(await balanceOf(alice, sbi)).toBe(-200_00)
    // Paid in cash after all.
    await edit({ paymentMethod: 'cash' })
    expect(await balanceOf(alice, sbi)).toBe(100_00)
    expect(await paidFromBank(alice, sbi)).toEqual([])
    // UPI, but from no account in particular.
    await edit({ bankAccountId: bankId })
    await edit({ paymentMethod: 'upi', bankAccountId: null })
    expect(await balanceOf(alice, bankId)).toBe(10_000_00)
    await edit({ bankAccountId: bankId })

    // The balance set by hand stays the base for what follows.
    await alice.mutation(api.banks.update, { bankId, name: 'HDFC', balanceCents: 5_000_00 })
    const trashId = await alice.mutation(api.personal.remove, { expenseId })
    expect(await balanceOf(alice, bankId)).toBe(5_300_00)
    await alice.mutation(api.trash.restore, { trashId })
    expect(await balanceOf(alice, bankId)).toBe(5_000_00)
    expect(await paidFromBank(alice, bankId)).toEqual([['Lunch', 300_00]])
  })

  test('a bank only pays in its own currency, and not together with a card', async () => {
    const alice = as(setup(), 'Alice')
    const bankId = await addBank(alice)
    const usd = spend('Domain', 12_00, { currency: 'USD' })
    await expect(alice.mutation(api.personal.add, { ...usd, bankAccountId: bankId })).rejects.toThrow(
      'HDFC is in INR',
    )
    const creditCardId = await alice.mutation(api.creditCards.create, {
      name: 'Regalia',
      statementDay: 1,
      dueDay: 20,
      currency: 'INR',
    })
    await expect(
      alice.mutation(api.personal.add, spend('Both', 100, { creditCardId, bankAccountId: bankId })),
    ).rejects.toThrow('not both')
    expect(await balanceOf(alice, bankId)).toBe(10_000_00)

    // Moved to another currency by an app that doesn't know banks: it comes off.
    const expenseId = await alice.mutation(api.personal.add, spend('Domain', 100_00, { bankAccountId: bankId }))
    await alice.mutation(api.personal.update, { expenseId, ...usd, receiptId: null })
    expect(await balanceOf(alice, bankId)).toBe(10_000_00)
    // And onto a credit card.
    await alice.mutation(api.personal.update, {
      expenseId,
      ...spend('Domain', 100_00, { bankAccountId: bankId }),
      receiptId: null,
    })
    await alice.mutation(api.personal.update, {
      expenseId,
      ...spend('Domain', 100_00, { creditCardId, bankAccountId: null }),
      receiptId: null,
    })
    expect(await balanceOf(alice, bankId)).toBe(10_000_00)
    expect(await alice.query(api.personal.expense, { id: expenseId })).toMatchObject({
      paymentMethod: 'card',
      creditCardId,
      bankAccountId: null,
    })
  })

  test('a refused expense takes nothing', async () => {
    const alice = as(setup(), 'Alice')
    const bankId = await addBank(alice)
    for (const bad of [{ amountCents: -500 }, { amountCents: 0 }, { date: '2026-13-01' }, { description: ' ' }]) {
      await expect(
        alice.mutation(api.personal.add, spend('Bad', 100, { bankAccountId: bankId, ...bad })),
      ).rejects.toThrow()
    }
    expect(await balanceOf(alice, bankId)).toBe(10_000_00)
  })
})

describe('with a friend', () => {
  test('the whole amount comes off, and only the payer’s bank', async () => {
    const t = setup()
    const { alice, bob, aliceSide, bobSide } = await linkedFriends(t)
    const bankId = await addBank(alice)
    const bobsBank = await addBank(bob)
    const dinner = { ...spend('Dinner', 600_00), split: 'equal' as const }

    await expect(
      alice.mutation(api.friends.addExpense, {
        friendId: aliceSide,
        ...dinner,
        paidBy: 'friend',
        bankAccountId: bankId,
      }),
    ).rejects.toThrow('Only whoever paid')

    const entryId = await alice.mutation(api.friends.addExpense, {
      friendId: aliceSide,
      ...dinner,
      paidBy: 'me',
      bankAccountId: bankId,
    })
    expect(await balanceOf(alice, bankId)).toBe(9_400_00)
    expect(await balanceOf(bob, bobsBank)).toBe(10_000_00)
    // Bob sees it was UPI, not from which bank.
    const theirs = await ledgerRow(bob, bobSide)
    expect(theirs).toMatchObject({ paidBy: 'friend', paymentMethod: 'upi' })
    expect(theirs).not.toHaveProperty('bankAccountId')
    expect(JSON.stringify(theirs)).not.toContain('bankCents')

    // Bob corrects the amount: it stays on Alice's bank, for the new amount.
    const edit = { entryId: theirs.id, ...dinner, amountCents: 700_00, paidBy: 'friend' as const, receiptId: null }
    await bob.mutation(api.friends.updateExpense, edit)
    expect(await balanceOf(alice, bankId)).toBe(9_300_00)
    await expect(
      bob.mutation(api.friends.updateExpense, { ...edit, paymentMethod: 'cash' }),
    ).rejects.toThrow('their bank account')

    // Bob deletes it, then undoes that: Alice's balance follows both times.
    const trashId = (await bob.mutation(api.friends.removeEntry, { entryId: theirs.id }))!
    expect(await balanceOf(alice, bankId)).toBe(10_000_00)
    await bob.mutation(api.trash.restore, { trashId })
    expect(await balanceOf(alice, bankId)).toBe(9_300_00)
    expect(await paidFromBank(alice, bankId)).toEqual([['Dinner', 700_00]])

    // Bob paid it, it turns out, from his bank.
    const again = await ledgerRow(bob, bobSide)
    await bob.mutation(api.friends.updateExpense, {
      ...edit,
      entryId: again.id,
      paidBy: 'me',
      bankAccountId: bobsBank,
    })
    expect(await balanceOf(alice, bankId)).toBe(10_000_00)
    expect(await balanceOf(bob, bobsBank)).toBe(9_300_00)
    expect(entryId).not.toBe(again.id)
  })

  test('settling up by UPI comes off too, until the payment is changed or rejected', async () => {
    const t = setup()
    const { alice, bob, aliceSide, bobSide } = await linkedFriends(t)
    const bankId = await addBank(alice)
    const pay = { amountCents: 400_00, currency: 'INR' as const, date: today() }
    await expect(
      alice.mutation(api.friends.addPayment, {
        friendId: aliceSide,
        ...pay,
        paidBy: 'friend',
        bankAccountId: bankId,
      }),
    ).rejects.toThrow('Only whoever paid')
    await alice.mutation(api.friends.addPayment, {
      friendId: aliceSide,
      ...pay,
      paidBy: 'me',
      bankAccountId: bankId,
    })
    const mine = await ledgerRow(alice, aliceSide)
    expect(mine).toMatchObject({ kind: 'payment', paymentMethod: 'upi', bankAccountId: bankId })
    expect(await balanceOf(alice, bankId)).toBe(9_600_00)
    expect(await paidFromBank(alice, bankId)).toEqual([['You paid Bob', 400_00]])

    await alice.mutation(api.friends.updatePayment, { entryId: mine.id, ...pay, amountCents: 500_00, paidBy: 'me' })
    expect(await balanceOf(alice, bankId)).toBe(9_500_00)

    const theirs = await ledgerRow(bob, bobSide)
    expect(theirs).not.toHaveProperty('bankAccountId')
    await bob.mutation(api.friends.answerPayment, { entryId: theirs.id, confirm: false })
    expect(await balanceOf(alice, bankId)).toBe(10_000_00)
  })

  test('removing the friend doesn’t bring the money back', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const bankId = await addBank(alice)
    const friendId = await alice.mutation(api.friends.create, { name: 'Sam' })
    await alice.mutation(api.friends.addExpense, {
      friendId,
      ...spend('Movie', 100_00),
      split: 'equal',
      paidBy: 'me',
      bankAccountId: bankId,
    })
    await alice.mutation(api.friends.remove, { friendId })
    await settle(t)
    expect(await balanceOf(alice, bankId)).toBe(9_900_00)
    expect(await paidFromBank(alice, bankId)).toEqual([])
  })
})

describe('in a group', () => {
  const rows = async (user: User, groupId: Id<'groups'>) =>
    (
      await user.query(api.groups.expenses, {
        groupId,
        q: '',
        category: 'all',
        paidBy: '',
        sort: 'date',
        order: 'desc',
        limit: 50,
      })
    ).items

  test('expenses you paid come off your bank, which only you see', async () => {
    const t = setup()
    const { alice, bob, aliceSide } = await linkedFriends(t)
    const bankId = await addBank(alice)
    const bobsBank = await addBank(bob)
    const groupId = await groupWithBob(alice, aliceSide)
    const expenseId = await alice.mutation(api.groups.addExpense, { groupId, ...hotel, bankAccountId: bankId })
    expect(await balanceOf(alice, bankId)).toBe(8_000_00)
    expect((await rows(alice, groupId))[0].bankAccountId).toBe(bankId)
    expect((await rows(bob, groupId))[0]).toMatchObject({ paymentMethod: 'upi', bankAccountId: null })
    expect(await bob.query(api.groups.expense, { groupId, expenseId })).toMatchObject({ bankAccountId: null })

    const edit = { expenseId, ...hotel, amountCents: 3000_00, receiptId: null }
    await expect(
      bob.mutation(api.groups.updateExpense, { ...edit, bankAccountId: bobsBank }),
    ).rejects.toThrow('Only whoever paid')
    await bob.mutation(api.groups.updateExpense, edit)
    expect(await balanceOf(alice, bankId)).toBe(7_000_00)

    const trashId = await bob.mutation(api.groups.removeExpense, { expenseId })
    expect(await balanceOf(alice, bankId)).toBe(10_000_00)
    await bob.mutation(api.trash.restore, { trashId })
    expect(await balanceOf(alice, bankId)).toBe(7_000_00)
  })

  test('one paid in your currency abroad takes what was really paid', async () => {
    const t = setup()
    const { alice, aliceSide } = await linkedFriends(t)
    const bankId = await addBank(alice)
    const groupId = await groupWithBob(alice, aliceSide, 'USD')
    const taxi = { ...hotel, description: 'Taxi', amountCents: 10_00, bankAccountId: bankId }
    await expect(alice.mutation(api.groups.addExpense, { groupId, ...taxi })).rejects.toThrow('HDFC is in INR')
    await alice.mutation(api.groups.addExpense, {
      groupId,
      ...taxi,
      original: { amountCents: 850_00, currency: 'INR', rate: 1 / 85 },
    })
    expect(await balanceOf(alice, bankId)).toBe(9_150_00)
  })

  test('settling up comes off the payer’s bank, and deleting it puts it back', async () => {
    const t = setup()
    const { alice, bob, aliceSide } = await linkedFriends(t)
    const bobsBank = await addBank(bob)
    const groupId = await groupWithBob(alice, aliceSide)
    await alice.mutation(api.groups.addExpense, { groupId, ...hotel })
    const pay = { groupId, from: 'm2', to: 'm1', amountCents: 1000_00, date: today(), bankAccountId: bobsBank }
    await expect(bob.mutation(api.groups.addPayment, { ...pay, from: 'm1', to: 'm2' })).rejects.toThrow(
      'Only whoever paid',
    )
    const paymentId = await bob.mutation(api.groups.addPayment, pay)
    expect(await balanceOf(bob, bobsBank)).toBe(9_000_00)
    expect(await paidFromBank(bob, bobsBank)).toEqual([['You paid Alice', 1000_00]])
    // Alice never got it.
    await alice.mutation(api.groups.answerPayment, { paymentId, confirm: false })
    expect(await balanceOf(bob, bobsBank)).toBe(10_000_00)

    const second = await bob.mutation(api.groups.addPayment, pay)
    await alice.mutation(api.groups.answerPayment, { paymentId: second, confirm: true })
    expect(await balanceOf(bob, bobsBank)).toBe(9_000_00)
    await bob.mutation(api.groups.removePayment, { paymentId: second })
    expect(await balanceOf(bob, bobsBank)).toBe(10_000_00)
  })

  test('someone who isn’t in the group any more keeps their balance as it is', async () => {
    const t = setup()
    const { alice, bob, aliceSide } = await linkedFriends(t)
    const bobsBank = await addBank(bob)
    const groupId = await groupWithBob(alice, aliceSide)
    const expenseId = await bob.mutation(api.groups.addExpense, {
      groupId,
      ...hotel,
      paidBy: 'm2',
      bankAccountId: bobsBank,
    })
    // m2 is just a name now.
    await t.run(async (ctx) => {
      const group = (await ctx.db.get('groups', groupId))!
      await ctx.db.patch('groups', groupId, {
        members: group.members.map((m) => (m.id === 'm2' ? { ...m, userId: undefined } : m)),
      })
    })
    expect(await paidFromBank(bob, bobsBank)).toEqual([])
    await alice.mutation(api.groups.updateExpense, {
      expenseId,
      ...hotel,
      paidBy: 'm2',
      amountCents: 1_00,
      paymentMethod: 'cash',
      receiptId: null,
    })
    await alice.mutation(api.groups.removeExpense, { expenseId })
    expect(await balanceOf(bob, bobsBank)).toBe(8_000_00)
  })
})

describe('recurring expenses', () => {
  test('come off the bank each time one is added, and not again when edited', async () => {
    const t = setup()
    vi.setSystemTime('2026-12-10T08:00:00Z')
    const alice = as(t, 'Alice')
    await givePro(t, 'Alice')
    const bankId = await addBank(alice)
    const sbi = await addBank(alice, { name: 'SBI' })
    const { date: _, ...rent } = spend('Rent', 3000_00)
    const recurringId = await alice.mutation(api.recurring.create, {
      kind: 'personal',
      ...rent,
      bankAccountId: bankId,
      frequency: 'monthly',
      startDate: '2026-12-10',
    })
    await settle(t)
    expect(await balanceOf(alice, bankId)).toBe(7_000_00)
    expect(await alice.query(api.recurring.list, {})).toMatchObject([
      { paymentMethod: 'upi', bankAccountId: bankId },
    ])

    const edit = { recurringId, ...rent, frequency: 'monthly' as const }
    await expect(
      alice.mutation(api.recurring.update, { ...edit, currency: 'USD', bankAccountId: bankId }),
    ).rejects.toThrow('HDFC is in INR')
    // From now on from SBI; the one already paid stays on HDFC.
    await alice.mutation(api.recurring.update, { ...edit, bankAccountId: sbi })
    expect(await balanceOf(alice, bankId)).toBe(7_000_00)
    vi.setSystemTime('2027-01-10T08:00:00Z')
    await t.mutation(internal.recurring.processDue, {})
    expect(await balanceOf(alice, bankId)).toBe(7_000_00)
    expect(await balanceOf(alice, sbi)).toBe(7_000_00)

    // In cash from now on: what was paid from a bank still was.
    await alice.mutation(api.recurring.update, { ...edit, paymentMethod: 'cash' })
    expect(await balanceOf(alice, sbi)).toBe(7_000_00)
    expect(await alice.query(api.recurring.list, {})).toMatchObject([
      { paymentMethod: 'cash', bankAccountId: null },
    ])

    // Its account gone, it's added as plain UPI.
    await alice.mutation(api.recurring.update, { ...edit, bankAccountId: sbi })
    await alice.mutation(api.banks.remove, { bankId: sbi })
    await settle(t)
    vi.setSystemTime('2027-02-10T08:00:00Z')
    await t.mutation(internal.recurring.processDue, {})
    const { items } = await alice.query(api.personal.month, { month: '2027-02' })
    expect(items).toMatchObject([{ description: 'Rent', paymentMethod: 'upi', bankAccountId: null }])
  })

  test('with a friend, only when you pay', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    await givePro(t, 'Alice')
    const bankId = await addBank(alice)
    const friendId = await alice.mutation(api.friends.create, { name: 'Sam' })
    const { date: _, ...wifi } = spend('Wifi', 800_00)
    const create = (paidBy: string) =>
      alice.mutation(api.recurring.create, {
        kind: 'friend',
        friendId,
        ...wifi,
        paidBy,
        split: 'equal',
        bankAccountId: bankId,
        frequency: 'monthly',
        startDate: today(),
      })
    await expect(create('friend')).rejects.toThrow('Only whoever paid')
    await create('me')
    await settle(t)
    expect(await balanceOf(alice, bankId)).toBe(9_200_00)
  })
})

test('removing an account keeps what was paid from it, as UPI', async () => {
  const t = setup()
  const { alice, aliceSide } = await linkedFriends(t)
  const bankId = await addBank(alice)
  const groupId = await groupWithBob(alice, aliceSide)
  const from = { bankAccountId: bankId }
  const lunch = await alice.mutation(api.personal.add, spend('Lunch', 100, from))
  const inTrash = await alice.mutation(api.personal.add, spend('Tea', 100, from))
  const trashId = await alice.mutation(api.personal.remove, { expenseId: inTrash })
  await alice.mutation(api.groups.addExpense, { groupId, ...hotel, ...from })
  await alice.mutation(api.groups.addPayment, {
    groupId,
    from: 'm1',
    to: 'm2',
    amountCents: 100,
    date: today(),
    ...from,
  })
  await alice.mutation(api.friends.addPayment, {
    friendId: aliceSide,
    amountCents: 100,
    currency: 'INR',
    paidBy: 'me',
    date: today(),
    ...from,
  })
  await alice.mutation(api.banks.remove, { bankId })
  await settle(t)
  expect(await alice.query(api.banks.mine, {})).toEqual([])
  expect(await alice.query(api.banks.activity, { bankId, limit: 50 })).toBeNull()
  expect(await alice.query(api.personal.expense, { id: lunch })).toMatchObject({
    paymentMethod: 'upi',
    bankAccountId: null,
  })
  await t.run(async (ctx) => {
    for (const table of ['personalExpenses', 'friendEntries', 'groupExpenses', 'groupPayments'] as const) {
      const left = await ctx.db.query(table).collect()
      expect(left.length).toBeGreaterThan(0)
      for (const row of left) expect([row.bankAccountId, row.bankCents]).toEqual([undefined, undefined])
    }
  })
  // One restored from the trash comes back without it.
  await alice.mutation(api.trash.restore, { trashId })
  expect(await alice.query(api.personal.expense, { id: lunch })).toMatchObject({ bankAccountId: null })
})

test('the list of what was paid shows more on request, newest first', async () => {
  const alice = as(setup(), 'Alice')
  const bankId = await addBank(alice)
  for (const day of ['03', '01', '02']) {
    await alice.mutation(api.personal.add, spend(`Day ${day}`, 100, { date: `2026-12-${day}`, bankAccountId: bankId }))
  }
  const two = await alice.query(api.banks.activity, { bankId, limit: 2 })
  expect(two!.items.map((i) => i.description)).toEqual(['Day 03', 'Day 02'])
  expect(two!.hasMore).toBe(true)
  expect(await alice.query(api.banks.activity, { bankId, limit: 3 })).toMatchObject({ hasMore: false })
})
