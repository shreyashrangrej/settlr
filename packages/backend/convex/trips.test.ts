import { describe, expect, test } from 'vitest'

import { addDays, nightsStayed, presentOn, tripDay } from '@settlr/shared/trip'
import { api, internal } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { as, givePro, setup, today, type Backend } from './test.setup'

const expense = (
  groupId: Id<'groups'>,
  overrides: Partial<{ description: string; amountCents: number; paidBy: string; date: string }> = {},
) => ({
  groupId,
  description: 'Dinner',
  amountCents: 30_000,
  paidBy: 'm1',
  splitAmong: ['m1', 'm2', 'm3'],
  category: 'food' as const,
  date: '2026-12-10',
  ...overrides,
})

async function trip(t: Backend, dates = { startDate: '2026-12-10', endDate: '2026-12-13' }) {
  const alice = as(t, 'Alice')
  const groupId = await alice.mutation(api.groups.create, {
    name: 'Goa trip',
    currency: 'INR',
    members: ['Bob', 'Cara'],
    ...dates,
  })
  return { alice, groupId }
}

// The member list as the edit form sends it, with changes for some.
const membersOf = async (
  alice: ReturnType<typeof as>,
  groupId: Id<'groups'>,
  changes: Record<string, { from?: string | null; to?: string | null }> = {},
) =>
  (await alice.query(api.groups.get, { groupId }))!.members.map((m) => ({
    id: m.id,
    name: m.name,
    ...changes[m.id],
  }))

describe('trip and stay dates', () => {
  test('a group can be a trip with a first and last day', async () => {
    const t = setup()
    const { alice, groupId } = await trip(t)
    expect(await alice.query(api.groups.get, { groupId })).toMatchObject({
      startDate: '2026-12-10',
      endDate: '2026-12-13',
    })
  })

  test('trip dates are checked', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const base = { name: 'Trip', currency: 'INR' as const, members: ['Bob'] }
    await expect(
      alice.mutation(api.groups.create, { ...base, startDate: '2026-12-10' }),
    ).rejects.toThrow(/both a first and a last day/)
    await expect(
      alice.mutation(api.groups.create, { ...base, startDate: '2026-12-10', endDate: '2026-12-09' }),
    ).rejects.toThrow(/can’t end before/)
    await expect(
      alice.mutation(api.groups.create, { ...base, startDate: '2026-13-01', endDate: '2026-13-02' }),
    ).rejects.toThrow(/valid date/)
  })

  test('members get stay dates; an older client’s edit keeps them, null clears them', async () => {
    const t = setup()
    const { alice, groupId } = await trip(t)
    await alice.mutation(api.groups.update, {
      groupId,
      name: 'Goa trip',
      currency: 'INR',
      members: await membersOf(alice, groupId, { m2: { from: '2026-12-11' }, m3: { to: '2026-12-12' } }),
    })
    let group = await alice.query(api.groups.get, { groupId })
    expect(group!.members.map((m) => [m.id, m.from ?? null, m.to ?? null])).toEqual([
      ['m1', null, null],
      ['m2', '2026-12-11', null],
      ['m3', null, '2026-12-12'],
    ])

    // An edit without dates (an older Android release) keeps them.
    await alice.mutation(api.groups.update, {
      groupId,
      name: 'Goa',
      currency: 'INR',
      members: (await membersOf(alice, groupId)).map(({ id, name }) => ({ id, name })),
    })
    group = await alice.query(api.groups.get, { groupId })
    expect(group!.members[1].from).toBe('2026-12-11')
    expect(group).toMatchObject({ name: 'Goa', startDate: '2026-12-10' })

    await alice.mutation(api.groups.update, {
      groupId,
      name: 'Goa',
      currency: 'INR',
      members: await membersOf(alice, groupId, { m2: { from: null } }),
      startDate: null,
      endDate: null,
    })
    group = await alice.query(api.groups.get, { groupId })
    expect(group!.members[1].from).toBeUndefined()
    expect(group).toMatchObject({ startDate: null, endDate: null })
  })

  test('a member can’t leave before arriving', async () => {
    const t = setup()
    const { alice, groupId } = await trip(t)
    await expect(
      alice.mutation(api.groups.update, {
        groupId,
        name: 'Goa trip',
        currency: 'INR',
        members: await membersOf(alice, groupId, { m2: { from: '2026-12-12', to: '2026-12-11' } }),
      }),
    ).rejects.toThrow(/Bob can’t leave before arriving/)
  })

  test('who was there on a day, and nights stayed', () => {
    const members = [
      { id: 'm1' },
      { id: 'm2', from: '2026-12-11' },
      { id: 'm3', to: '2026-12-11' },
    ]
    expect(presentOn(members, '2026-12-10')).toEqual(['m1', 'm3'])
    expect(presentOn(members, '2026-12-11')).toEqual(['m1', 'm2', 'm3'])
    expect(presentOn(members, '2026-12-12')).toEqual(['m1', 'm2'])
    // Nobody there: everyone, so an expense always has someone.
    expect(presentOn([{ id: 'm1', from: '2027-01-01' }], '2026-12-12')).toEqual(['m1'])
    const dates = { startDate: '2026-12-10', endDate: '2026-12-13' }
    expect(members.map((m) => nightsStayed(m, dates))).toEqual([3, 2, 1])
    expect(nightsStayed({}, { startDate: null, endDate: null })).toBeNull()
    expect(tripDay({ startDate: '2026-12-10', endDate: '2026-12-13' }, '2026-12-11')).toEqual({
      phase: 'during',
      total: 4,
      day: 2,
    })
    expect(tripDay(dates, '2026-12-08')).toMatchObject({ phase: 'before', daysToGo: 2 })
    expect(tripDay(dates, '2026-12-14')).toMatchObject({ phase: 'after' })
  })
})

describe('a trip’s days', () => {
  test('spending per day of the trip, against a daily budget', async () => {
    const t = setup()
    const { alice, groupId } = await trip(t)
    await alice.mutation(api.groups.addExpense, expense(groupId, { date: '2026-12-10' }))
    await alice.mutation(api.groups.addExpense, expense(groupId, { date: '2026-12-10', amountCents: 6_000 }))
    await alice.mutation(api.groups.addExpense, expense(groupId, { date: '2026-12-12', amountCents: 12_000 }))
    // Before the trip: not one of its days.
    await alice.mutation(api.groups.addExpense, expense(groupId, { date: '2026-12-01' }))
    await givePro(t, 'Alice')
    await alice.mutation(api.groups.setBudget, { groupId, budgetCents: 100_000 })

    expect(await alice.query(api.trips.daily, { groupId })).toEqual({
      startDate: '2026-12-10',
      endDate: '2026-12-13',
      days: [
        { date: '2026-12-10', cents: 36_000 },
        { date: '2026-12-11', cents: 0 },
        { date: '2026-12-12', cents: 12_000 },
        { date: '2026-12-13', cents: 0 },
      ],
      totalCents: 48_000,
      dailyBudgetCents: 25_000,
    })
  })

  test('not a trip, or not your group: nothing', async () => {
    const t = setup()
    const { groupId } = await trip(t)
    expect(await as(t, 'Mallory').query(api.trips.daily, { groupId })).toBeNull()
    const plain = await as(t, 'Alice').mutation(api.groups.create, {
      name: 'Flat',
      currency: 'INR',
      members: ['Bob'],
    })
    expect(await as(t, 'Alice').query(api.trips.daily, { groupId: plain })).toBeNull()
  })
})

describe('Trip Wrapped', () => {
  test('the totals, the priciest day, the biggest expense, who paid most and the favourite', async () => {
    const t = setup()
    const { alice, groupId } = await trip(t)
    await alice.mutation(api.groups.addExpense, expense(groupId, { description: 'Chai', amountCents: 3_000 }))
    await alice.mutation(api.groups.addExpense, expense(groupId, { description: 'chai ', amountCents: 3_000, date: '2026-12-11' }))
    await alice.mutation(api.groups.addExpense, expense(groupId, { description: 'Hotel', amountCents: 90_000, paidBy: 'm2', date: '2026-12-11' }))
    await alice.mutation(api.groups.addExpense, expense(groupId, { description: 'Cab', amountCents: 9_000, date: '2026-12-13' }))

    const wrapped = await alice.query(api.trips.wrapped, { groupId })
    expect(wrapped).toMatchObject({
      name: 'Goa trip',
      isTrip: true,
      totalCents: 105_000,
      expenseCount: 4,
      memberCount: 3,
      dayCount: 4,
      perPersonCents: 35_000,
      perDayCents: 26_250,
      priciestDay: { date: '2026-12-11', cents: 93_000 },
      biggest: { description: 'Hotel', amountCents: 90_000 },
      topPayer: { name: 'Bob', paidCents: 90_000 },
      topCategory: { category: 'food', cents: 105_000 },
      favourite: { description: 'Chai', count: 2 },
    })
    expect(wrapped!.days).toHaveLength(3)
    expect(await as(t, 'Mallory').query(api.trips.wrapped, { groupId })).toBeNull()
  })

  test('an empty group has nothing to rank', async () => {
    const t = setup()
    const { alice, groupId } = await trip(t)
    expect(await alice.query(api.trips.wrapped, { groupId })).toMatchObject({
      totalCents: 0,
      priciestDay: null,
      biggest: null,
      topPayer: null,
      favourite: null,
    })
  })
})

describe('when a trip ends', () => {
  // A trip that ended yesterday, with Bob on Settlr owing Alice.
  async function endedTrip(t: Backend) {
    const yesterday = addDays(today(), -1)
    const { alice, groupId } = await trip(t, { startDate: addDays(today(), -4), endDate: yesterday })
    const token = (await alice.mutation(api.groups.setLink, { groupId, link: 'invite', enabled: true }))!
    const bob = as(t, 'Bob')
    await bob.mutation(api.groups.join, { token, memberId: 'm2' })
    await alice.mutation(api.groups.addExpense, expense(groupId, { date: yesterday }))
    return { alice, bob, groupId }
  }

  test('whoever still owes gets one nudge to settle', async () => {
    const t = setup()
    const { bob, groupId } = await endedTrip(t)
    await t.mutation(internal.trips.endTrips, {})
    await t.mutation(internal.trips.endTrips, {})
    const reminders = (await bob.query(api.notifications.list, {})).items.filter((n) => n.kind === 'reminder')
    expect(reminders).toHaveLength(1)
    expect(reminders[0]).toMatchObject({ actorName: 'Settlr', amountCents: 10_000, groupId })
  })

  test('once everyone is square it archives itself, and not again if unarchived', async () => {
    const t = setup()
    const { alice, groupId } = await endedTrip(t)
    await t.mutation(internal.trips.endTrips, {})
    for (const from of ['m2', 'm3']) {
      await alice.mutation(api.groups.addPayment, { groupId, from, to: 'm1', amountCents: 10_000, date: today() })
    }
    await t.mutation(internal.trips.endTrips, {})
    expect((await alice.query(api.groups.get, { groupId }))!.archived).toBe(true)
    await alice.mutation(api.groups.setArchived, { groupId, archived: false })
    await t.mutation(internal.trips.endTrips, {})
    expect((await alice.query(api.groups.get, { groupId }))!.archived).toBe(false)
  })

  test('a trip still running, or one without expenses, is left alone', async () => {
    const t = setup()
    const { alice, groupId } = await trip(t, { startDate: today(), endDate: addDays(today(), 2) })
    await alice.mutation(api.groups.addExpense, expense(groupId, { date: today() }))
    const empty = await trip(t, { startDate: addDays(today(), -3), endDate: addDays(today(), -1) })
    await t.mutation(internal.trips.endTrips, {})
    expect((await alice.query(api.groups.get, { groupId }))!.archived).toBe(false)
    expect((await alice.query(api.groups.get, { groupId: empty.groupId }))!.archived).toBe(false)
  })
})
