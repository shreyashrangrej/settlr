import { describe, expect, test } from 'vitest'

import { api } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { as, setup, today, type Backend } from './test.setup'
import { PAY_CLAIMS_PER_DAY } from './payLinks'

// Alice's group with Bob and Cara (names only): Alice paid 900 for all
// three, so Bob and Cara owe her 300 each.
async function owedGroup(t: Backend) {
  const alice = as(t, 'Alice')
  const groupId = await alice.mutation(api.groups.create, {
    name: 'Goa trip',
    currency: 'INR',
    members: ['Bob', 'Cara'],
  })
  await alice.mutation(api.groups.addExpense, {
    groupId,
    description: 'Dinner',
    amountCents: 90_000,
    paidBy: 'm1',
    splitAmong: ['m1', 'm2', 'm3'],
    category: 'food',
    date: today(),
  })
  return { alice, groupId }
}

const nets = async (alice: ReturnType<typeof as>, groupId: Id<'groups'>) =>
  Object.fromEntries(
    (await alice.query(api.groups.get, { groupId }))!.members.map((m) => [m.id, m.netCents]),
  )

describe('pay links in a group', () => {
  test('show what one member owes, and the expenses behind it, without signing in', async () => {
    const t = setup()
    const { alice, groupId } = await owedGroup(t)
    const token = await alice.mutation(api.payLinks.forGroupMember, { groupId, memberId: 'm2' })
    // Asking again gives the same link.
    expect(await alice.mutation(api.payLinks.forGroupMember, { groupId, memberId: 'm2' })).toBe(token)

    const page = await t.query(api.payLinks.get, { token })
    expect(page).toMatchObject({
      payeeName: 'Alice',
      payerName: 'Bob',
      where: 'Goa trip',
      currency: 'INR',
      amountCents: 30_000,
      pending: false,
      upiId: null,
    })
    expect(page!.lines).toEqual([
      { description: 'Dinner', date: today(), amountCents: 90_000, shareCents: 30_000, paidByThem: false },
    ])
  })

  test('shows the UPI id of the person owed', async () => {
    const t = setup()
    const { alice, groupId } = await owedGroup(t)
    await alice.mutation(api.profiles.update, { upiId: 'alice@okbank', weeklyDigest: false })
    const token = await alice.mutation(api.payLinks.forGroupMember, { groupId, memberId: 'm2' })
    expect((await t.query(api.payLinks.get, { token }))!.upiId).toBe('alice@okbank')
  })

  test('“I’ve paid” records a payment for the person owed to confirm, once', async () => {
    const t = setup()
    const { alice, groupId } = await owedGroup(t)
    const token = await alice.mutation(api.payLinks.forGroupMember, { groupId, memberId: 'm2' })
    await t.mutation(api.payLinks.markPaid, { token })

    // The balance moves straight away, like any payment someone records.
    expect(await nets(alice, groupId)).toEqual({ m1: 30_000, m2: 0, m3: -30_000 })
    const [payment] = await alice.query(api.groups.payments, { groupId })
    expect(payment).toMatchObject({ from: 'm2', to: 'm1', amountCents: 30_000, unconfirmed: true, canConfirm: true })
    expect((await t.query(api.payLinks.get, { token }))!.pending).toBe(true)
    await expect(t.mutation(api.payLinks.markPaid, { token })).rejects.toThrow(/told already/)

    // Alice is told.
    const { items } = await alice.query(api.notifications.list, {})
    expect(items[0]).toMatchObject({ kind: 'group_payment', actorName: 'Bob', amountCents: 30_000 })

    await alice.mutation(api.groups.answerPayment, { paymentId: payment.id, confirm: true })
    const after = await t.query(api.payLinks.get, { token })
    expect(after).toMatchObject({ pending: false, amountCents: 0 })
    await expect(t.mutation(api.payLinks.markPaid, { token })).rejects.toThrow(/nothing to pay/)
  })

  test('a payment that never arrived is taken back, and the link works again', async () => {
    const t = setup()
    const { alice, groupId } = await owedGroup(t)
    const token = await alice.mutation(api.payLinks.forGroupMember, { groupId, memberId: 'm3' })
    await t.mutation(api.payLinks.markPaid, { token })
    const [payment] = await alice.query(api.groups.payments, { groupId })
    await alice.mutation(api.groups.answerPayment, { paymentId: payment.id, confirm: false })
    expect(await nets(alice, groupId)).toEqual({ m1: 60_000, m2: -30_000, m3: -30_000 })
    expect((await t.query(api.payLinks.get, { token }))!).toMatchObject({ pending: false, amountCents: 30_000 })
  })

  test('“I’ve paid” is capped per link', async () => {
    const t = setup()
    const { alice, groupId } = await owedGroup(t)
    const token = await alice.mutation(api.payLinks.forGroupMember, { groupId, memberId: 'm2' })
    for (let i = 0; i < PAY_CLAIMS_PER_DAY; i++) {
      await t.mutation(api.payLinks.markPaid, { token })
      const [payment] = await alice.query(api.groups.payments, { groupId })
      await alice.mutation(api.groups.answerPayment, { paymentId: payment.id, confirm: false })
    }
    await expect(t.mutation(api.payLinks.markPaid, { token })).rejects.toThrow(/Too many tries/)
  })

  test('only the group’s members can make links, and only for someone else in it', async () => {
    const t = setup()
    const { alice, groupId } = await owedGroup(t)
    await expect(
      as(t, 'Mallory').mutation(api.payLinks.forGroupMember, { groupId, memberId: 'm2' }),
    ).rejects.toThrow(/doesn’t exist/)
    await expect(
      alice.mutation(api.payLinks.forGroupMember, { groupId, memberId: 'm1' }),
    ).rejects.toThrow(/someone else/)
    await expect(
      alice.mutation(api.payLinks.forGroupMember, { groupId, memberId: 'm9' }),
    ).rejects.toThrow(/someone else/)
  })

  test('a bad token shows nothing, and links stop working with the group', async () => {
    const t = setup()
    const { alice, groupId } = await owedGroup(t)
    expect(await t.query(api.payLinks.get, { token: 'nope' })).toBeNull()
    expect(await t.query(api.payLinks.get, { token: '0'.repeat(32) })).toBeNull()
    await expect(t.mutation(api.payLinks.markPaid, { token: '0'.repeat(32) })).rejects.toThrow(/no longer works/)
    const token = await alice.mutation(api.payLinks.forGroupMember, { groupId, memberId: 'm2' })
    await alice.mutation(api.groups.remove, { groupId })
    expect(await t.query(api.payLinks.get, { token })).toBeNull()
  })
})

describe('pay links for a friend', () => {
  test('a friend not on Settlr pays from the link; Alice confirms it', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const friendId = await alice.mutation(api.friends.create, { name: 'Sam' })
    await alice.mutation(api.friends.addExpense, {
      friendId,
      description: 'Movie',
      amountCents: 1_000,
      currency: 'USD',
      category: 'entertainment',
      paidBy: 'me',
      split: 'equal',
      date: today(),
    })
    const token = await alice.mutation(api.payLinks.forFriend, { friendId, currency: 'USD' })
    expect(await t.query(api.payLinks.get, { token })).toMatchObject({
      payeeName: 'Alice',
      payerName: 'Sam',
      where: null,
      amountCents: 500,
      lines: [{ description: 'Movie', amountCents: 1_000, shareCents: 500, paidByThem: false }],
    })

    await t.mutation(api.payLinks.markPaid, { token })
    expect((await alice.query(api.friends.get, { friendId }))!.balances).toEqual({})
    const { items } = await alice.query(api.friends.entries, {
      friendId,
      q: '',
      category: 'all',
      paidBy: '',
      sort: 'date',
      order: 'desc',
      limit: 20,
    })
    const payment = items.find((e) => e.kind === 'payment')!
    expect(payment).toMatchObject({ paidBy: 'friend', amountCents: 500, unconfirmed: true, canConfirm: true })
    await alice.mutation(api.friends.answerPayment, { entryId: payment.id, confirm: true })
    expect((await t.query(api.payLinks.get, { token }))!).toMatchObject({ pending: false, amountCents: 0 })
  })

  test('a linked friend’s ledger gets the payment too, and only Alice can confirm it', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const bob = as(t, 'Bob')
    const friendId = await alice.mutation(api.friends.create, { name: 'Bob', email: 'bob@example.com' })
    const { requests } = await bob.query(api.notifications.list, {})
    await bob.mutation(api.notifications.acceptRequest, { requestId: requests[0].id })
    await alice.mutation(api.friends.addExpense, {
      friendId,
      description: 'Cab',
      amountCents: 2_000,
      currency: 'INR',
      category: 'transport',
      paidBy: 'me',
      split: 'full',
      date: today(),
    })
    const token = await alice.mutation(api.payLinks.forFriend, { friendId, currency: 'INR' })
    await t.mutation(api.payLinks.markPaid, { token })

    const [bobSide] = await bob.query(api.friends.list, {})
    expect(bobSide.balances).toEqual({})
    const bobLedger = await bob.query(api.friends.entries, {
      friendId: bobSide.id,
      q: '',
      category: 'all',
      paidBy: '',
      sort: 'date',
      order: 'desc',
      limit: 20,
    })
    const bobPayment = bobLedger.items.find((e) => e.kind === 'payment')!
    expect(bobPayment).toMatchObject({ paidBy: 'me', canConfirm: false })
    await expect(
      bob.mutation(api.friends.answerPayment, { entryId: bobPayment.id, confirm: true }),
    ).rejects.toThrow(/nothing to confirm/)
  })

  test('someone else’s friend can’t be linked to', async () => {
    const t = setup()
    const friendId = await as(t, 'Alice').mutation(api.friends.create, { name: 'Sam' })
    await expect(
      as(t, 'Mallory').mutation(api.payLinks.forFriend, { friendId, currency: 'USD' }),
    ).rejects.toThrow(/doesn’t exist/)
  })

  test('removing the friend removes the link', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const friendId = await alice.mutation(api.friends.create, { name: 'Sam' })
    const token = await alice.mutation(api.payLinks.forFriend, { friendId, currency: 'USD' })
    expect(await t.query(api.payLinks.get, { token })).not.toBeNull()
    await alice.mutation(api.friends.remove, { friendId })
    expect(await t.query(api.payLinks.get, { token })).toBeNull()
  })
})
