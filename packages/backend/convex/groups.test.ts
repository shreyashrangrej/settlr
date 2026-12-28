import { describe, expect, test } from 'vitest'

import { api } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { as, setup, today, type Backend } from './test.setup'

// A group of three (Alice owns it; Bob and Cara are just names) in INR.
async function tripGroup(t: Backend) {
  const alice = as(t, 'Alice')
  const groupId = await alice.mutation(api.groups.create, {
    name: 'Goa trip',
    currency: 'INR',
    members: ['Bob', 'Cara'],
  })
  return { alice, groupId }
}

const expense = (overrides: Partial<{
  description: string
  amountCents: number
  paidBy: string
  splitAmong: Array<string>
}> = {}) => ({
  description: 'Dinner',
  amountCents: 90_000,
  paidBy: 'm1',
  splitAmong: ['m1', 'm2', 'm3'],
  category: 'food' as const,
  date: today(),
  ...overrides,
})

const net = (group: { members: Array<{ id: string; netCents: number }> } | null) =>
  Object.fromEntries(group!.members.map((m) => [m.id, m.netCents]))

describe('group balances', () => {
  test('an equal split moves the balances and the settle-up plan', async () => {
    const t = setup()
    const { alice, groupId } = await tripGroup(t)
    await alice.mutation(api.groups.addExpense, { groupId, ...expense() })

    const group = await alice.query(api.groups.get, { groupId })
    // Alice paid 900 and owes 300 of it: the others owe her 300 each.
    expect(net(group)).toEqual({ m1: 60_000, m2: -30_000, m3: -30_000 })
    expect(group!.settlements).toEqual([
      { from: 'm2', to: 'm1', amountCents: 30_000 },
      { from: 'm3', to: 'm1', amountCents: 30_000 },
    ])
    expect(group!.totalCents).toBe(90_000)
    expect(group!.expenseCount).toBe(1)
  })

  test('leftover cents go to the first members, so shares add up', async () => {
    const t = setup()
    const { alice, groupId } = await tripGroup(t)
    await alice.mutation(api.groups.addExpense, { groupId, ...expense({ amountCents: 100 }) })

    const group = await alice.query(api.groups.get, { groupId })
    // 100 cents three ways: 34 + 33 + 33.
    expect(net(group)).toEqual({ m1: 66, m2: -33, m3: -33 })
    expect(Object.values(net(group)).reduce((a, b) => a + b, 0)).toBe(0)
  })

  test('a percent split is stored as what each member owes', async () => {
    const t = setup()
    const { alice, groupId } = await tripGroup(t)
    await alice.mutation(api.groups.addExpense, {
      groupId,
      ...expense({ amountCents: 10_000 }),
      split: { mode: 'percent', inputs: { m1: 5000, m2: 3000, m3: 2000 } },
    })
    const group = await alice.query(api.groups.get, { groupId })
    expect(net(group)).toEqual({ m1: 5000, m2: -3000, m3: -2000 })
  })

  test('a split that doesn’t add up is refused', async () => {
    const t = setup()
    const { alice, groupId } = await tripGroup(t)
    await expect(
      alice.mutation(api.groups.addExpense, {
        groupId,
        ...expense(),
        split: { mode: 'percent', inputs: { m1: 5000, m2: 3000 } },
      }),
    ).rejects.toThrow('not 100%')
    await expect(
      alice.mutation(api.groups.addExpense, { groupId, ...expense({ amountCents: 0 }) }),
    ).rejects.toThrow('greater than zero')
    await expect(
      alice.mutation(api.groups.addExpense, { groupId, ...expense({ paidBy: 'm9' }) }),
    ).rejects.toThrow('not a member')
  })

  test('editing an expense replaces its effect instead of adding to it', async () => {
    const t = setup()
    const { alice, groupId } = await tripGroup(t)
    const expenseId = await alice.mutation(api.groups.addExpense, { groupId, ...expense() })
    await alice.mutation(api.groups.updateExpense, {
      expenseId,
      ...expense({ amountCents: 30_000, paidBy: 'm2' }),
      receiptId: null,
    })
    const group = await alice.query(api.groups.get, { groupId })
    expect(net(group)).toEqual({ m1: -10_000, m2: 20_000, m3: -10_000 })
    expect(group!.totalCents).toBe(30_000)
  })

  // The Android app doesn't edit these, so it leaves them out.
  test('an edit that leaves out tags and the original currency keeps them', async () => {
    const t = setup()
    const { alice, groupId } = await tripGroup(t)
    const original = { amountCents: 1_000, currency: 'USD' as const, rate: 90 }
    const expenseId = await alice.mutation(api.groups.addExpense, {
      groupId,
      ...expense(),
      tags: ['beach'],
      original,
    })
    const edit = { expenseId, ...expense({ description: 'Shack dinner' }), receiptId: null }
    const saved = () => alice.query(api.groups.expense, { groupId, expenseId })

    await alice.mutation(api.groups.updateExpense, edit)
    expect(await saved()).toMatchObject({ description: 'Shack dinner', tags: ['beach'], original })

    // Sent, they change; [] and null clear them.
    await alice.mutation(api.groups.updateExpense, { ...edit, tags: ['goa'], original: { ...original, rate: 91 } })
    expect(await saved()).toMatchObject({ tags: ['goa'], original: { rate: 91 } })
    await alice.mutation(api.groups.updateExpense, { ...edit, tags: [], original: null })
    expect(await saved()).toMatchObject({ tags: [], original: null })

    // $10 at 90 isn't ₹800, so a new amount alone doesn't keep it.
    await alice.mutation(api.groups.updateExpense, { ...edit, tags: ['goa'], original })
    await alice.mutation(api.groups.updateExpense, { ...edit, amountCents: 80_000 })
    expect(await saved()).toMatchObject({ amountCents: 80_000, tags: ['goa'], original: null })
  })

  test('an itemised bill saved back as the same amounts keeps its items', async () => {
    const t = setup()
    const { alice, groupId } = await tripGroup(t)
    const items = [
      { name: 'Fish thali', amountCents: 50_000, memberIds: ['m1', 'm2'] },
      { name: 'Prawn curry', amountCents: 30_000, memberIds: ['m3'] },
    ]
    const expenseId = await alice.mutation(api.groups.addExpense, {
      groupId,
      ...expense(),
      split: { mode: 'items', items, extraCents: 10_000 },
    })
    const saved = async () => (await alice.query(api.groups.expense, { groupId, expenseId }))!
    const { owed } = (await saved()).split!
    const before = net(await alice.query(api.groups.get, { groupId }))
    const edit = { expenseId, ...expense({ description: 'Beach lunch' }), receiptId: null }

    await alice.mutation(api.groups.updateExpense, { ...edit, split: { mode: 'exact', inputs: owed } })
    expect(await saved()).toMatchObject({
      description: 'Beach lunch',
      split: { mode: 'items', items, extraCents: 10_000, owed },
    })
    expect(net(await alice.query(api.groups.get, { groupId }))).toEqual(before)

    // Different amounts are a new split.
    const inputs = { m1: 40_000, m2: 20_000, m3: 30_000 }
    await alice.mutation(api.groups.updateExpense, { ...edit, split: { mode: 'exact', inputs } })
    expect((await saved()).split).toMatchObject({ mode: 'exact', owed: inputs })
    expect((await saved()).split!.items).toBeUndefined()
    expect(net(await alice.query(api.groups.get, { groupId }))).toEqual({ m1: 50_000, m2: -20_000, m3: -30_000 })
  })

  test('a settle-up payment clears what was owed', async () => {
    const t = setup()
    const { alice, groupId } = await tripGroup(t)
    await alice.mutation(api.groups.addExpense, { groupId, ...expense() })
    await alice.mutation(api.groups.addPayment, {
      groupId,
      from: 'm2',
      to: 'm1',
      amountCents: 30_000,
      date: today(),
    })
    const group = await alice.query(api.groups.get, { groupId })
    expect(net(group)).toEqual({ m1: 30_000, m2: 0, m3: -30_000 })
    expect(group!.settlements).toEqual([{ from: 'm3', to: 'm1', amountCents: 30_000 }])
  })
})

describe('trash', () => {
  test('deleting puts the balances back, restoring brings them back', async () => {
    const t = setup()
    const { alice, groupId } = await tripGroup(t)
    const expenseId = await alice.mutation(api.groups.addExpense, { groupId, ...expense() })

    const trashId = await alice.mutation(api.groups.removeExpense, { expenseId })
    let group = await alice.query(api.groups.get, { groupId })
    expect(net(group)).toEqual({ m1: 0, m2: 0, m3: 0 })
    expect(group!.expenseCount).toBe(0)
    expect(await alice.query(api.trash.list, {})).toMatchObject([
      { description: 'Dinner', amountCents: 90_000, kind: 'group', where: 'Goa trip' },
    ])

    await alice.mutation(api.trash.restore, { trashId })
    group = await alice.query(api.groups.get, { groupId })
    expect(net(group)).toEqual({ m1: 60_000, m2: -30_000, m3: -30_000 })
    expect(await alice.query(api.trash.list, {})).toEqual([])
  })
})

describe('access', () => {
  test('signed-out callers are refused', async () => {
    const t = setup()
    await expect(t.query(api.groups.list, {})).rejects.toThrow('Sign in')
  })

  test('someone outside the group can’t see or change it', async () => {
    const t = setup()
    const { alice, groupId } = await tripGroup(t)
    const expenseId = await alice.mutation(api.groups.addExpense, { groupId, ...expense() })
    const mallory = as(t, 'Mallory')

    expect(await mallory.query(api.groups.get, { groupId })).toBeNull()
    expect(await mallory.query(api.groups.list, {})).toEqual([])
    await expect(
      mallory.mutation(api.groups.addExpense, { groupId, ...expense() }),
    ).rejects.toThrow('doesn’t exist')
    await expect(mallory.mutation(api.groups.removeExpense, { expenseId })).rejects.toThrow(
      'doesn’t exist',
    )
    // Nothing changed.
    const group = await alice.query(api.groups.get, { groupId })
    expect(group!.expenseCount).toBe(1)
  })

  test('a malformed id from the URL is a missing group, not an error', async () => {
    const t = setup()
    expect(await as(t, 'Alice').query(api.groups.get, { groupId: 'not-an-id' })).toBeNull()
  })
})

describe('invite links', () => {
  test('joining as an existing member keeps their history and shows the group', async () => {
    const t = setup()
    const { alice, groupId } = await tripGroup(t)
    await alice.mutation(api.groups.addExpense, { groupId, ...expense() })
    const token = await alice.mutation(api.groups.setLink, {
      groupId,
      link: 'invite',
      enabled: true,
    })
    const bob = as(t, 'Bob')

    const invite = await bob.query(api.groups.invite, { token: token! })
    expect(invite!.open.map((m) => m.name)).toEqual(['Bob', 'Cara'])
    expect(invite).toMatchObject({ invitedBy: 'Alice', memberCount: 3 })
    await bob.mutation(api.groups.join, { token: token!, memberId: 'm2' })

    const group = await bob.query(api.groups.get, { groupId })
    expect(group!.meMemberId).toBe('m2')
    expect(group!.isOwner).toBe(false)
    expect((await bob.query(api.groups.list, {}))[0].myNetCents).toBe(-30_000)
    // Alice is told.
    const { items } = await alice.query(api.notifications.list, {})
    expect(items[0]).toMatchObject({ kind: 'group_joined', actorName: 'Bob' })
  })

  test('a payment recorded for a linked member waits for them to confirm', async () => {
    const t = setup()
    const { alice, groupId } = await tripGroup(t)
    await alice.mutation(api.groups.addExpense, { groupId, ...expense() })
    const token = (await alice.mutation(api.groups.setLink, {
      groupId,
      link: 'invite',
      enabled: true,
    }))!
    const bob = as(t, 'Bob')
    await bob.mutation(api.groups.join, { token, memberId: 'm2' })

    // Alice says she paid Bob; only Bob can confirm or reject it.
    const paymentId = await alice.mutation(api.groups.addPayment, {
      groupId,
      from: 'm1',
      to: 'm2',
      amountCents: 1000,
      date: today(),
    })
    await expect(
      alice.mutation(api.groups.answerPayment, { paymentId, confirm: true }),
    ).rejects.toThrow('Only the person who got this payment')
    await bob.mutation(api.groups.answerPayment, { paymentId, confirm: false })

    // Rejecting deletes it, so the balances are as before the payment.
    const group = await alice.query(api.groups.get, { groupId })
    expect(net(group)).toEqual({ m1: 60_000, m2: -30_000, m3: -30_000 })
  })

  test('the owner editing the group keeps whoever joined by the link', async () => {
    const t = setup()
    const { alice, groupId } = await tripGroup(t)
    const token = (await alice.mutation(api.groups.setLink, {
      groupId,
      link: 'invite',
      enabled: true,
    }))!
    const bob = as(t, 'Bob')
    await bob.mutation(api.groups.join, { token, memberId: 'm2' })

    // What the edit form sends for Bob, who isn't Alice's friend: no friendId.
    const members = [
      { id: 'm1', name: 'Alice' },
      { id: 'm2', name: 'Bob' },
      { id: 'm3', name: 'Cara' },
    ]
    await alice.mutation(api.groups.update, { groupId, name: 'Goa 2026', currency: 'INR', members })
    expect((await bob.query(api.groups.get, { groupId }))!.name).toBe('Goa 2026')

    // Choosing "Not on Settlr" (null) still unlinks him.
    await alice.mutation(api.groups.update, {
      groupId,
      name: 'Goa 2026',
      currency: 'INR',
      members: members.map((m) => ({ ...m, friendId: null })),
    })
    expect(await bob.query(api.groups.get, { groupId })).toBeNull()
  })

  test('someone who joins after a member left doesn’t inherit their expenses', async () => {
    const t = setup()
    const { alice, groupId } = await tripGroup(t)
    const expenseId = await alice.mutation(api.groups.addExpense, {
      groupId,
      ...expense({ amountCents: 3000, splitAmong: ['m1', 'm3'] }),
    })
    const trashId = await alice.mutation(api.groups.removeExpense, { expenseId })
    // Cara (m3) leaves, Dave arrives.
    const keep = [
      { id: 'm1', name: 'Alice' },
      { id: 'm2', name: 'Bob' },
    ]
    await alice.mutation(api.groups.update, { groupId, name: 'Goa trip', currency: 'INR', members: keep })
    await alice.mutation(api.groups.update, {
      groupId,
      name: 'Goa trip',
      currency: 'INR',
      members: [...keep, { name: 'Dave' }],
    })
    const dave = (await alice.query(api.groups.get, { groupId }))!.members.find(
      (m) => m.name === 'Dave',
    )!
    expect(dave.id).not.toBe('m3')
    await expect(alice.mutation(api.trash.restore, { trashId })).rejects.toThrow('left the group')
  })

  test('a member who owes can be reminded once a day', async () => {
    const t = setup()
    const { alice, groupId } = await tripGroup(t)
    await alice.mutation(api.groups.addExpense, { groupId, ...expense() })
    const token = (await alice.mutation(api.groups.setLink, {
      groupId,
      link: 'invite',
      enabled: true,
    }))!
    const bob = as(t, 'Bob')
    await bob.mutation(api.groups.join, { token, memberId: 'm2' })

    await alice.mutation(api.groups.remindMember, { groupId, memberId: 'm2' })
    await expect(
      alice.mutation(api.groups.remindMember, { groupId, memberId: 'm2' }),
    ).rejects.toThrow('already reminded today')
    const { items } = await bob.query(api.notifications.list, {})
    expect(items.filter((n) => n.kind === 'reminder')).toHaveLength(1)
  })

  test('a disabled link stops working', async () => {
    const t = setup()
    const { alice, groupId } = await tripGroup(t)
    const token = (await alice.mutation(api.groups.setLink, {
      groupId,
      link: 'invite',
      enabled: true,
    }))!
    await alice.mutation(api.groups.setLink, { groupId, link: 'invite', enabled: false })
    await expect(
      as(t, 'Bob').mutation(api.groups.join, { token, memberId: null }),
    ).rejects.toThrow('no longer works')
    void (groupId satisfies Id<'groups'>)
  })
})

describe('the edit form’s friend links', () => {
  test('the owner sees which connected friend each member is; others see nothing', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const bob = as(t, 'Bob')
    const friendId = await alice.mutation(api.friends.create, {
      name: 'Bob',
      email: 'bob@example.com',
    })
    const { requests } = await bob.query(api.notifications.list, {})
    await bob.mutation(api.notifications.acceptRequest, { requestId: requests[0].id })

    const { groupId } = await tripGroup(t)
    expect(await alice.query(api.groups.memberFriends, { groupId })).toEqual({})
    await alice.mutation(api.groups.update, {
      groupId,
      name: 'Goa trip',
      currency: 'INR',
      members: [
        { id: 'm1', name: 'Alice' },
        { id: 'm2', name: 'Bob', friendId },
        { id: 'm3', name: 'Cara' },
      ],
    })
    expect(await alice.query(api.groups.memberFriends, { groupId })).toEqual({ m2: friendId })
    // Bob is a member now, but the links are the owner's.
    expect(await bob.query(api.groups.memberFriends, { groupId })).toEqual({})
    expect(await as(t, 'Mallory').query(api.groups.memberFriends, { groupId })).toEqual({})
  })
})

describe('the expense list', () => {
  test('category and payer filters return the matching expenses newest first', async () => {
    const t = setup()
    const { alice, groupId } = await tripGroup(t)
    const add = (description: string, date: string, category: 'food' | 'transport', paidBy: string) =>
      alice.mutation(api.groups.addExpense, {
        groupId,
        ...expense({ description, paidBy }),
        category,
        date,
      })
    await add('Lunch', '2026-05-01', 'food', 'm1')
    await add('Train', '2026-05-02', 'transport', 'm2')
    await add('Dinner', '2026-05-03', 'food', 'm2')
    await add('Taxi', '2026-05-04', 'transport', 'm1')

    const list = (filters: { category?: 'all' | 'food' | 'transport'; paidBy?: string }) =>
      alice.query(api.groups.expenses, {
        groupId,
        q: '',
        category: filters.category ?? 'all',
        paidBy: filters.paidBy ?? '',
        sort: 'date',
        order: 'desc',
        limit: 10,
      })
    const names = async (filters: Parameters<typeof list>[0]) =>
      (await list(filters)).items.map((e) => e.description)

    expect(await names({ category: 'food' })).toEqual(['Dinner', 'Lunch'])
    expect(await names({ paidBy: 'm2' })).toEqual(['Dinner', 'Train'])
    expect(await names({ category: 'transport', paidBy: 'm1' })).toEqual(['Taxi'])
    expect(await names({})).toEqual(['Taxi', 'Dinner', 'Train', 'Lunch'])
  })

  test('expenses.month prunes inactive groups via byMonth and tracks date edits, deletes and restores', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const janGroup = await alice.mutation(api.groups.create, {
      name: 'Jan Trip',
      currency: 'USD',
      members: ['Bob'],
    })
    const febGroup = await alice.mutation(api.groups.create, {
      name: 'Feb Trip',
      currency: 'USD',
      members: ['Bob'],
    })
    await alice.mutation(api.groups.create, {
      name: 'Empty Group',
      currency: 'USD',
      members: ['Bob'],
    })

    await alice.mutation(api.groups.addExpense, {
      groupId: janGroup,
      description: 'Jan hotel',
      amountCents: 10_000,
      paidBy: 'm1',
      splitAmong: ['m1', 'm2'],
      category: 'lodging',
      date: '2026-01-15',
    })
    const febExp = await alice.mutation(api.groups.addExpense, {
      groupId: febGroup,
      description: 'Feb dinner',
      amountCents: 4_000,
      paidBy: 'm1',
      splitAmong: ['m1', 'm2'],
      category: 'food',
      date: '2026-02-10',
    })

    const monthItems = (month: string) =>
      alice.query(api.expenses.month, {
        month,
        q: '',
        category: 'all',
        source: 'all',
        sort: 'date',
        order: 'desc',
        limit: 20,
      })

    expect((await monthItems('2026-01')).items.map((i) => i.description)).toEqual(['Jan hotel'])
    expect((await monthItems('2026-02')).items.map((i) => i.description)).toEqual(['Feb dinner'])
    expect((await monthItems('2026-03')).items).toEqual([])

    // Moving an expense to a different month updates byMonth so pruning follows it.
    await alice.mutation(api.groups.updateExpense, {
      expenseId: febExp,
      description: 'March dinner',
      amountCents: 4_000,
      paidBy: 'm1',
      splitAmong: ['m1', 'm2'],
      category: 'food',
      date: '2026-03-05',
      receiptId: null,
    })
    expect((await monthItems('2026-02')).items).toEqual([])
    expect((await monthItems('2026-03')).items.map((i) => i.description)).toEqual(['March dinner'])

    // Deleting removes the month from byMonth; restoring puts it back.
    const trashId = await alice.mutation(api.groups.removeExpense, { expenseId: febExp })
    expect((await monthItems('2026-03')).items).toEqual([])
    await alice.mutation(api.trash.restore, { trashId })
    expect((await monthItems('2026-03')).items.map((i) => i.description)).toEqual(['March dinner'])
  })
})
