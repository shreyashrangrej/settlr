import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { api, internal } from './_generated/api'
import { as, givePro, setup, today, type Backend } from './test.setup'

const month = () => today().slice(0, 7)

const spent = (overrides: Record<string, unknown> = {}) => ({
  description: 'Medicines',
  amountCents: 45000,
  currency: 'INR' as const,
  category: 'health' as const,
  date: today(),
  ...overrides,
})

// Removing a member untags their expenses in scheduled mutations.
async function settle(t: Backend) {
  await t.finishAllScheduledFunctions(vi.runAllTimers)
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

async function withMom(t: Backend) {
  await givePro(t, 'Alice')
  const alice = as(t, 'Alice')
  const momId = await alice.mutation(api.family.create, { name: 'Mom', relation: 'parent' })
  return { alice, momId }
}

describe('family members', () => {
  test('need Pro to add, and names are checked', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    await expect(
      alice.mutation(api.family.create, { name: 'Mom', relation: 'parent' }),
    ).rejects.toThrow('Family members are part of Settlr Pro.')

    await givePro(t, 'Alice')
    await alice.mutation(api.family.create, { name: '  Mom ', relation: 'parent' })
    await alice.mutation(api.family.create, { name: 'Aarav', relation: 'child' })
    await expect(
      alice.mutation(api.family.create, { name: 'mom', relation: 'other' }),
    ).rejects.toThrow('You already have a family member called mom.')
    await expect(alice.mutation(api.family.create, { name: ' ', relation: 'other' })).rejects.toThrow(
      'Name can’t be empty.',
    )
    expect(await alice.query(api.family.list, {})).toMatchObject([
      { name: 'Aarav', relation: 'child' },
      { name: 'Mom', relation: 'parent' },
    ])
  })

  test('stop at 20', async () => {
    const t = setup()
    await givePro(t, 'Alice')
    const alice = as(t, 'Alice')
    for (let i = 0; i < 20; i++) {
      await alice.mutation(api.family.create, { name: `Cousin ${i}`, relation: 'relative' })
    }
    await expect(
      alice.mutation(api.family.create, { name: 'One more', relation: 'relative' }),
    ).rejects.toThrow('up to 20 family members')
  })

  test('expenses for them are yours, tagged, and add up per person', async () => {
    const t = setup()
    const { alice, momId } = await withMom(t)
    const kidId = await alice.mutation(api.family.create, { name: 'Aarav', relation: 'child' })

    await alice.mutation(api.personal.add, spent({ familyMemberId: momId }))
    await alice.mutation(api.personal.add, spent({ description: 'Checkup', amountCents: 80000, familyMemberId: momId }))
    await alice.mutation(api.personal.add, spent({ description: 'Fees', amountCents: 300000, category: 'education', familyMemberId: kidId }))
    await alice.mutation(api.personal.add, spent({ description: 'Lunch', amountCents: 20000, category: 'food' }))
    await alice.mutation(api.personal.add, spent({ description: 'Mom in dollars', amountCents: 1000, currency: 'USD', familyMemberId: momId }))

    // Personal spending has all of it, each with who it was for.
    const personal = await alice.query(api.personal.month, { month: month() })
    expect(personal.items).toHaveLength(5)
    expect(personal.totals).toEqual([
      { currency: 'INR', cents: 445000 },
      { currency: 'USD', cents: 1000 },
    ])
    const byName = Object.fromEntries(personal.items.map((e) => [e.description, e.familyMember?.name ?? null]))
    expect(byName).toEqual({
      Medicines: 'Mom',
      Checkup: 'Mom',
      Fees: 'Aarav',
      Lunch: null,
      'Mom in dollars': 'Mom',
    })

    // One member's page: just theirs, with totals and categories.
    const mom = await alice.query(api.family.member, { memberId: momId, month: month() })
    expect(mom?.member).toMatchObject({ name: 'Mom', relation: 'parent' })
    expect(mom?.items.map((e) => e.description).sort()).toEqual(['Checkup', 'Medicines', 'Mom in dollars'])
    expect(mom?.totals).toEqual([
      { currency: 'INR', cents: 125000 },
      { currency: 'USD', cents: 1000 },
    ])
    expect(mom?.byCategory[0]).toMatchObject({ category: 'health', currency: 'INR', cents: 125000 })

    // The overview: each member's month, and the family's.
    const overview = await alice.query(api.family.overview, { month: month() })
    expect(overview.members).toMatchObject([
      { name: 'Aarav', count: 1, totals: [{ currency: 'INR', cents: 300000 }] },
      {
        name: 'Mom',
        count: 3,
        totals: [
          { currency: 'INR', cents: 125000 },
          { currency: 'USD', cents: 1000 },
        ],
      },
    ])
    expect(overview.count).toBe(4)
    expect(overview.totals).toEqual([
      { currency: 'INR', cents: 425000 },
      { currency: 'USD', cents: 1000 },
    ])

    // Another month is empty.
    const empty = await alice.query(api.family.member, { memberId: momId, month: '2001-01' })
    expect(empty?.items).toEqual([])
    expect(empty?.totals).toEqual([])
  })

  test('putting an expense on someone needs Pro, but a downgrade never blocks editing', async () => {
    const t = setup()
    const { alice, momId } = await withMom(t)
    const dadId = await alice.mutation(api.family.create, { name: 'Dad', relation: 'parent' })
    const expenseId = await alice.mutation(api.personal.add, spent({ familyMemberId: momId }))

    await t.mutation(internal.billing.grant, { userId: 'test|alice', on: false })
    await expect(
      alice.mutation(api.personal.add, spent({ familyMemberId: momId })),
    ).rejects.toThrow('Family members are part of Settlr Pro.')
    // Plain expenses are still free.
    await alice.mutation(api.personal.add, spent({ description: 'Mine' }))

    // Editing keeps Mom, whether the client sends her or leaves her out.
    const update = { expenseId, ...spent({ description: 'Medicines, again' }), receiptId: null }
    await alice.mutation(api.personal.update, { ...update, familyMemberId: momId })
    await alice.mutation(api.personal.update, update)
    expect((await alice.query(api.personal.expense, { id: expenseId }))?.familyMember?.name).toBe('Mom')
    // Moving it to Dad needs Pro; taking Mom off doesn't.
    await expect(
      alice.mutation(api.personal.update, { ...update, familyMemberId: dadId }),
    ).rejects.toThrow('Settlr Pro')
    await alice.mutation(api.personal.update, { ...update, familyMemberId: null })
    expect((await alice.query(api.personal.expense, { id: expenseId }))?.familyMember).toBeNull()

    // Renaming and removing stay free; reading too.
    await alice.mutation(api.family.update, { memberId: momId, name: 'Amma', relation: 'parent' })
    expect((await alice.query(api.family.member, { memberId: momId, month: month() }))?.member.name).toBe('Amma')
    await alice.mutation(api.family.remove, { memberId: dadId })
  })

  test('someone else’s family members are unreadable and unusable', async () => {
    const t = setup()
    const { alice, momId } = await withMom(t)
    await alice.mutation(api.personal.add, spent({ familyMemberId: momId }))
    await givePro(t, 'Bob')
    const bob = as(t, 'Bob')

    expect(await bob.query(api.family.member, { memberId: momId, month: month() })).toBeNull()
    expect(await bob.query(api.family.member, { memberId: 'not-an-id', month: month() })).toBeNull()
    expect(await bob.query(api.family.list, {})).toEqual([])
    expect((await bob.query(api.family.overview, { month: month() })).members).toEqual([])
    await expect(
      bob.mutation(api.personal.add, spent({ familyMemberId: momId })),
    ).rejects.toThrow('That family member doesn’t exist.')
    await expect(
      bob.mutation(api.family.update, { memberId: momId, name: 'Mine now', relation: 'other' }),
    ).rejects.toThrow('That family member doesn’t exist.')
    await expect(bob.mutation(api.family.remove, { memberId: momId })).rejects.toThrow(
      'That family member doesn’t exist.',
    )
    await expect(
      bob.mutation(api.recurring.create, {
        kind: 'personal',
        description: 'Phone plan',
        amountCents: 39900,
        currency: 'INR',
        category: 'utilities',
        familyMemberId: momId,
        frequency: 'monthly',
        startDate: today(),
      }),
    ).rejects.toThrow('That family member doesn’t exist.')
    expect((await alice.query(api.family.list, {}))[0]?.name).toBe('Mom')
  })

  test('removing a member keeps their expenses as yours', async () => {
    const t = setup()
    const { alice, momId } = await withMom(t)
    await alice.mutation(api.personal.add, spent({ familyMemberId: momId }))
    await alice.mutation(api.personal.add, spent({ description: 'Checkup', familyMemberId: momId }))
    const recurringId = await alice.mutation(api.recurring.create, {
      kind: 'personal',
      description: 'Phone plan',
      amountCents: 39900,
      currency: 'INR',
      category: 'utilities',
      familyMemberId: momId,
      frequency: 'monthly',
      startDate: '2099-01-01',
    })

    await alice.mutation(api.family.remove, { memberId: momId })
    await settle(t)

    expect(await alice.query(api.family.list, {})).toEqual([])
    const personal = await alice.query(api.personal.month, { month: month() })
    expect(personal.items).toHaveLength(2)
    expect(personal.items.every((e) => e.familyMember === null)).toBe(true)
    await t.run(async (ctx) => {
      expect((await ctx.db.get('recurring', recurringId))?.familyMemberId).toBeUndefined()
      const tagged = await ctx.db
        .query('personalExpenses')
        .withIndex('by_familyMemberId_and_date', (q) => q.eq('familyMemberId', momId))
        .collect()
      expect(tagged).toEqual([])
    })
  })

  test('the month list and search say who a personal expense was for', async () => {
    const t = setup()
    const { alice, momId } = await withMom(t)
    await alice.mutation(api.personal.add, spent({ familyMemberId: momId }))
    await alice.mutation(api.personal.add, spent({ description: 'Coffee', amountCents: 8000 }))
    const friendId = await alice.mutation(api.friends.create, { name: 'Sam' })
    await alice.mutation(api.friends.addExpense, {
      friendId,
      description: 'Medicines for Sam',
      amountCents: 2000,
      currency: 'INR',
      category: 'health',
      date: today(),
      paidBy: 'me',
      split: 'equal',
    })

    const list = await alice.query(api.expenses.month, {
      month: month(),
      q: '',
      category: 'all',
      source: 'all',
      sort: 'date',
      order: 'desc',
      limit: 10,
    })
    const forOf = (d: string) => list.items.find((i) => i.description === d)?.forMember
    expect(forOf('Medicines')).toEqual({ id: momId, name: 'Mom' })
    expect(forOf('Coffee')).toBeNull()
    expect(forOf('Medicines for Sam')).toBeNull()

    const found = await alice.query(api.search.everything, { q: 'medicines' })
    expect(found.expenses.map((e) => [e.description, e.forMember?.name ?? null])).toEqual(
      expect.arrayContaining([
        ['Medicines', 'Mom'],
        ['Medicines for Sam', null],
      ]),
    )

    // Once she's removed, the expense is just yours again.
    await alice.mutation(api.family.remove, { memberId: momId })
    await settle(t)
    const after = await alice.query(api.expenses.month, {
      month: month(),
      q: 'Medicines',
      category: 'all',
      source: 'personal',
      sort: 'date',
      order: 'desc',
      limit: 10,
    })
    expect(after.items.map((i) => i.forMember)).toEqual([null])
  })

  test('a restored expense comes back to its member, unless they were removed', async () => {
    const t = setup()
    const { alice, momId } = await withMom(t)
    const dadId = await alice.mutation(api.family.create, { name: 'Dad', relation: 'parent' })
    const forMom = await alice.mutation(api.personal.add, spent({ familyMemberId: momId }))
    const forDad = await alice.mutation(api.personal.add, spent({ description: 'Glasses', familyMemberId: dadId }))
    const momTrash = await alice.mutation(api.personal.remove, { expenseId: forMom })
    const dadTrash = await alice.mutation(api.personal.remove, { expenseId: forDad })
    await alice.mutation(api.family.remove, { memberId: dadId })
    await settle(t)

    await alice.mutation(api.trash.restore, { trashId: momTrash })
    await alice.mutation(api.trash.restore, { trashId: dadTrash })
    const items = (await alice.query(api.personal.month, { month: month() })).items
    const byName = Object.fromEntries(items.map((e) => [e.description, e.familyMember?.name ?? null]))
    expect(byName).toEqual({ Medicines: 'Mom', Glasses: null })
  })

  test('a repeating expense for a member adds expenses for them', async () => {
    const t = setup()
    const { alice, momId } = await withMom(t)
    await alice.mutation(api.recurring.create, {
      kind: 'personal',
      description: 'Phone plan',
      amountCents: 39900,
      currency: 'INR',
      category: 'utilities',
      familyMemberId: momId,
      frequency: 'monthly',
      startDate: today(),
    })
    await t.mutation(internal.recurring.processDue, {})
    const mom = await alice.query(api.family.member, { memberId: momId, month: month() })
    expect(mom?.items).toMatchObject([{ description: 'Phone plan', recurring: true }])
    const list = await alice.query(api.recurring.list, {})
    expect(list[0]).toMatchObject({ where: 'For Mom', href: `/family/${momId}` })
  })

  test('Claude, ChatGPT and the assistant can log an expense for a family member', async () => {
    const t = setup()
    const { alice, momId } = await withMom(t)
    const call = async (name: string, args: Record<string, unknown>) => {
      const reply = JSON.parse(
        await alice.action(api.mcp.handle, {
          method: 'tools/call',
          params: JSON.stringify({ name, arguments: args }),
        }),
      ) as { result: { isError: boolean; content: Array<{ text: string }> } }
      return { error: reply.result.isError, text: reply.result.content[0].text }
    }

    const listed = await call('list_friends_and_groups', {})
    expect(JSON.parse(listed.text).family_members).toEqual(['Mom'])

    const added = await call('add_personal_expense', {
      description: 'Medicines',
      amount: 450,
      currency: 'INR',
      category: 'health',
      for_family_member: 'mom',
    })
    expect(added.error).toBe(false)
    const unknown = await call('add_personal_expense', {
      description: 'Shoes',
      amount: 900,
      category: 'shopping',
      for_family_member: 'Grandpa',
    })
    expect(unknown).toMatchObject({ error: true })
    expect(unknown.text).toContain('There’s no family member called “Grandpa”.')

    const mom = await alice.query(api.family.member, { memberId: momId, month: month() })
    expect(mom?.items).toMatchObject([{ description: 'Medicines', amountCents: 45000 }])
  })
})
