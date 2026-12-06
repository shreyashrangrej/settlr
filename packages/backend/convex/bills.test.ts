import { describe, expect, test } from 'vitest'

import { api } from './_generated/api'
import { as, setup, today, type Backend } from './test.setup'
import { MAX_OPEN_BILLS } from './bills'

// Alice's group (Bob and Cara are names) and a dinner bill she paid:
// pizza 600, beer 300, fries 100, plus 100 of tax and tip.
async function dinnerBill(t: Backend) {
  const alice = as(t, 'Alice')
  const groupId = await alice.mutation(api.groups.create, {
    name: 'Goa trip',
    currency: 'INR',
    members: ['Bob', 'Cara'],
  })
  const { billId, token } = await alice.mutation(api.bills.create, {
    groupId,
    description: 'Dinner',
    paidBy: 'm1',
    category: 'food',
    date: today(),
    items: [
      { name: 'Pizza', amountCents: 60_000 },
      { name: 'Beer', amountCents: 30_000 },
      { name: 'Fries', amountCents: 10_000 },
    ],
    extraCents: 10_000,
  })
  return { alice, groupId, billId, token }
}

const claim = (t: Backend, token: string, itemIndex: number, memberId: string, claimed = true) =>
  t.mutation(api.bills.claim, { token, itemIndex, memberId, claimed })

describe('bills the table claims', () => {
  test('anyone with the link sees the bill and claims items; the shares add up as they go', async () => {
    const t = setup()
    const { token } = await dinnerBill(t)
    const fresh = await t.query(api.bills.get, { token })
    expect(fresh).toMatchObject({
      description: 'Dinner',
      groupName: 'Goa trip',
      totalCents: 110_000,
      unclaimed: 3,
      owed: {},
      saved: false,
      viewerMemberId: null,
      groupId: null,
    })

    // Without signing in: Alice and Bob shared the pizza, Cara had the beer.
    await claim(t, token, 0, 'm1')
    await claim(t, token, 0, 'm2')
    await claim(t, token, 1, 'm3')
    const partial = await t.query(api.bills.get, { token })
    expect(partial!.items.map((i) => i.memberIds)).toEqual([['m1', 'm2'], ['m3'], []])
    expect(partial!.unclaimed).toBe(1)
    // 900 claimed of 1000 in items: 90 of the 100 tax so far.
    expect(Object.values(partial!.owed).reduce((a, b) => a + b, 0)).toBe(99_000)

    // Unclaiming works too.
    await claim(t, token, 1, 'm3', false)
    expect((await t.query(api.bills.get, { token }))!.items[1].memberIds).toEqual([])
  })

  test('saving makes a group expense split by item, with tax spread by what each had', async () => {
    const t = setup()
    const { alice, groupId, billId, token } = await dinnerBill(t)
    await claim(t, token, 0, 'm1')
    await claim(t, token, 0, 'm2')
    await claim(t, token, 1, 'm3')
    await expect(alice.mutation(api.bills.save, { billId })).rejects.toThrow(/Nobody has claimed “Fries”/)
    await claim(t, token, 2, 'm2')

    // A signed-in member sees they can save it.
    expect(await alice.query(api.bills.get, { token })).toMatchObject({ viewerMemberId: 'm1', groupId })
    await alice.mutation(api.bills.save, { billId })

    // Items: Alice 300, Bob 300 + 100, Cara 300; the 100 tax goes 30/40/30.
    const group = await alice.query(api.groups.get, { groupId })
    expect(Object.fromEntries(group!.members.map((m) => [m.id, m.netCents]))).toEqual({
      m1: 110_000 - 33_000,
      m2: -44_000,
      m3: -33_000,
    })
    const { items } = await alice.query(api.groups.expenses, {
      groupId,
      q: '',
      category: 'all',
      paidBy: '',
      sort: 'date',
      order: 'desc',
      limit: 10,
    })
    expect(items[0]).toMatchObject({ description: 'Dinner', amountCents: 110_000, splitMode: 'items' })

    // Saved: no more claiming, and it's no longer listed as open.
    expect((await t.query(api.bills.get, { token }))!.saved).toBe(true)
    await expect(claim(t, token, 0, 'm3')).rejects.toThrow(/saved already/)
    await expect(alice.mutation(api.bills.save, { billId })).rejects.toThrow(/saved already/)
    expect(await alice.query(api.bills.open, { groupId })).toEqual([])
  })

  test('the group page lists open bills with how far claiming has got', async () => {
    const t = setup()
    const { alice, groupId, token } = await dinnerBill(t)
    await claim(t, token, 0, 'm1')
    expect(await alice.query(api.bills.open, { groupId })).toMatchObject([
      { description: 'Dinner', totalCents: 110_000, itemCount: 3, claimedCount: 1, token },
    ])
  })

  test('claims must name someone in the group and an item on the bill', async () => {
    const t = setup()
    const { token } = await dinnerBill(t)
    await expect(claim(t, token, 0, 'm9')).rejects.toThrow(/someone from the group/)
    await expect(claim(t, token, 7, 'm1')).rejects.toThrow(/item is gone/)
    await expect(claim(t, token, 0.5, 'm1')).rejects.toThrow(/item is gone/)
    await expect(claim(t, '0'.repeat(32), 0, 'm1')).rejects.toThrow(/no longer works/)
    expect(await t.query(api.bills.get, { token: 'x' })).toBeNull()
  })

  test('a bill’s figures are checked', async () => {
    const t = setup()
    const { alice, groupId } = await dinnerBill(t)
    const bill = {
      groupId,
      description: 'Lunch',
      paidBy: 'm1',
      category: 'food' as const,
      date: today(),
      items: [{ name: 'Thali', amountCents: 20_000 }],
    }
    await expect(alice.mutation(api.bills.create, { ...bill, items: [] })).rejects.toThrow(/at least one item/)
    await expect(alice.mutation(api.bills.create, { ...bill, paidBy: 'm9' })).rejects.toThrow(/payer/)
    await expect(alice.mutation(api.bills.create, { ...bill, extraCents: 30_000 })).rejects.toThrow(/Tax and tip/)
    await expect(
      alice.mutation(api.bills.create, { ...bill, items: [{ name: 'Thali', amountCents: -5 }] }),
    ).rejects.toThrow(/greater than zero/)
    // A discount is fine.
    await alice.mutation(api.bills.create, { ...bill, extraCents: -2_000 })
  })

  test('only the group’s members can start, save, list or delete its bills', async () => {
    const t = setup()
    const { groupId, billId, token } = await dinnerBill(t)
    const mallory = as(t, 'Mallory')
    await expect(
      mallory.mutation(api.bills.create, {
        groupId,
        description: 'Sneaky',
        paidBy: 'm1',
        category: 'food',
        date: today(),
        items: [{ name: 'Thing', amountCents: 100 }],
      }),
    ).rejects.toThrow(/doesn’t exist/)
    for (const i of [0, 1, 2]) await claim(t, token, i, 'm1')
    await expect(mallory.mutation(api.bills.save, { billId })).rejects.toThrow(/doesn’t exist/)
    await expect(mallory.mutation(api.bills.remove, { billId })).rejects.toThrow(/doesn’t exist/)
    expect(await mallory.query(api.bills.open, { groupId })).toEqual([])
    // Signed in but not in the group: can see and claim, not save.
    expect(await mallory.query(api.bills.get, { token })).toMatchObject({ viewerMemberId: null })
  })

  test('a member deletes a bill, and its link stops working', async () => {
    const t = setup()
    const { alice, billId, token } = await dinnerBill(t)
    await alice.mutation(api.bills.remove, { billId })
    expect(await t.query(api.bills.get, { token })).toBeNull()
  })

  test('a group can have a limited number of open bills', async () => {
    const t = setup()
    const { alice, groupId } = await dinnerBill(t)
    const bill = {
      groupId,
      description: 'Snack',
      paidBy: 'm1',
      category: 'food' as const,
      date: today(),
      items: [{ name: 'Chai', amountCents: 2_000 }],
    }
    for (let i = 1; i < MAX_OPEN_BILLS; i++) await alice.mutation(api.bills.create, bill)
    await expect(alice.mutation(api.bills.create, bill)).rejects.toThrow(/Save or delete one/)
  })
})
