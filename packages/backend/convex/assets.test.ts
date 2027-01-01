import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import {
  formatCompactMoney,
  formatPercent,
  gainOf,
  grow,
  mainCurrency,
  monthEnds,
  parseDecimal,
  parseValueToCents,
  unitsValueCents,
  valueOn,
} from '@settlr/shared/assets'
import { api } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { as, setup } from './test.setup'

// Assets: what you own and what it's worth, by hand or at a yearly rate,
// with a history that editing, topping up and selling keep right.

const TODAY = '2026-12-15'

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(`${TODAY}T10:00:00Z`))
})
afterEach(() => {
  vi.useRealTimers()
})

type User = ReturnType<typeof as>

const gold = {
  name: 'Gold coins',
  kind: 'gold' as const,
  currency: 'INR' as const,
  date: TODAY,
  valueCents: 1_20_000_00,
}
const fd = {
  name: 'HDFC FD',
  kind: 'deposit' as const,
  currency: 'INR' as const,
  date: TODAY,
  investedCents: 1_00_000_00,
  boughtOn: '2025-12-15',
  ratePercent: 8,
  maturesOn: '2027-12-15',
}
const fund = {
  name: 'Index fund',
  kind: 'fund' as const,
  currency: 'INR' as const,
  date: TODAY,
  units: 100,
  unitPrice: 50,
  investedCents: 4_000_00,
}

const add = (user: User, asset: typeof gold | typeof fd | typeof fund, more = {}) =>
  user.mutation(api.assets.create, { ...asset, ...more })

const get = async (user: User, assetId: string, today = TODAY) =>
  (await user.query(api.assets.get, { assetId, today }))!

const worth = async (user: User, assetId: string, today = TODAY) =>
  (await get(user, assetId, today)).asset.valueCents

const points = async (user: User, assetId: string) =>
  (await get(user, assetId)).values.map((v) => [v.date, v.valueCents])

const set = (user: User, assetId: Id<'assets'>, valueCents: number, date = TODAY) =>
  user.mutation(api.assets.setValues, { date, values: [{ assetId, valueCents }] })

describe('the math', () => {
  test('a deposit compounds quarterly and stops when it matures', () => {
    const start = { date: '2025-01-01', valueCents: 1_00_000_00 }
    const deposit = { kind: 'deposit' as const, ratePercent: 8, maturesOn: '2026-01-01' }
    // 100,000 × 1.02^4
    expect(grow(start, deposit, '2026-01-01')).toBe(1_08_243_22)
    expect(grow(start, deposit, '2030-01-01')).toBe(1_08_243_22)
    expect(grow(start, deposit, '2025-01-01')).toBe(1_00_000_00)
    expect(grow(start, deposit, '2024-06-01')).toBe(1_00_000_00)
  })

  test('anything else changes by its rate a year, up or down', () => {
    const start = { date: '2025-01-01', valueCents: 10_00_000_00 }
    expect(grow(start, { kind: 'retirement', ratePercent: 8.25 }, '2026-01-01')).toBe(10_82_500_00)
    expect(grow(start, { kind: 'vehicle', ratePercent: -15 }, '2027-01-01')).toBe(7_22_500_00)
    expect(grow(start, { kind: 'gold' }, '2027-01-01')).toBe(10_00_000_00)
  })

  test('the value on a day is the last one set by then, and nothing before or once sold', () => {
    const values = [
      { date: '2026-03-10', valueCents: 100 },
      { date: '2026-05-10', valueCents: 300 },
    ]
    expect(valueOn({ kind: 'gold' }, values, '2026-03-09')).toBe(0)
    // 51 of the 61 days from 100 to 300.
    expect(valueOn({ kind: 'gold' }, values, '2026-04-30')).toBe(267)
    // With a rate it goes by that, until the next one.
    expect(valueOn({ kind: 'gold', ratePercent: 100 }, values, '2026-03-10')).toBe(100)
    expect(valueOn({ kind: 'gold', ratePercent: 1 }, values, '2026-05-09')).toBe(100)
    expect(valueOn({ kind: 'gold' }, values, '2026-05-10')).toBe(300)
    const sold = { kind: 'gold' as const, soldOn: '2026-06-01' }
    expect(valueOn(sold, values, '2026-05-31')).toBe(300)
    expect(valueOn(sold, values, '2026-06-01')).toBe(0)
  })

  test('month ends, across a year and February', () => {
    expect(monthEnds('2027-03-05', 3)).toEqual([
      '2026-12-31',
      '2027-01-31',
      '2027-02-28',
      '2027-03-05',
    ])
  })

  test('units, percentages, axis labels and typed numbers', () => {
    expect(unitsValueCents(12.345, 45.1234)).toBe(557_05)
    expect(unitsValueCents(1, 1.005)).toBe(101)
    expect(gainOf(150, 100)).toEqual({ cents: 50, percent: 50 })
    expect(gainOf(150, 0)).toEqual({ cents: 150, percent: null })
    expect(gainOf(150, null)).toBeNull()
    expect([formatPercent(12.44), formatPercent(-3), formatPercent(0.01)]).toEqual([
      '+12.4%',
      '−3%',
      '0%',
    ])
    expect(formatCompactMoney(1_25_00_000_00, 'INR')).toBe('₹1.25Cr')
    expect(formatCompactMoney(12_50_000_00, 'INR')).toBe('₹12.5L')
    expect(formatCompactMoney(1_500_000_00, 'USD')).toBe('$1.5M')
    expect(formatCompactMoney(0, 'EUR')).toBe('€0')
    expect(parseValueToCents('1,20,000.50')).toBe(1_20_000_50)
    expect(parseValueToCents('0')).toBe(0)
    expect(parseValueToCents('-5')).toBeNull()
    expect(parseDecimal('45.1234')).toBe(45.1234)
    expect(parseDecimal('-15')).toBe(-15)
    expect(parseDecimal('4x')).toBeNull()
    expect(mainCurrency([{ currency: 'USD' }, { currency: 'INR' }, { currency: 'INR' }])).toBe('INR')
  })
})

describe('adding', () => {
  test('lists what you own, largest first, with your bank accounts', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    await add(alice, fund)
    await add(alice, gold, { heldAt: ' Locker ', note: '' })
    await alice.mutation(api.banks.create, { name: 'SBI', currency: 'INR', balanceCents: 500_00 })
    const { assets, banks } = await alice.query(api.assets.overview, { today: TODAY })
    expect(assets.map((a) => [a.name, a.valueCents, a.heldAt, a.note])).toEqual([
      ['Gold coins', 1_20_000_00, 'Locker', null],
      ['Index fund', 5_000_00, null, null],
    ])
    expect(banks.map((b) => [b.name, b.balanceCents])).toEqual([['SBI', 500_00]])
  })

  test('a deposit needs only what was put in, and grows by itself', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const id = await add(alice, fd)
    expect(await worth(alice, id)).toBe(1_08_243_22)
    expect(await worth(alice, id, '2025-12-15')).toBe(1_00_000_00)
    // Two years of 2% a quarter, then no more.
    expect(await worth(alice, id, '2027-12-15')).toBe(1_17_165_94)
    expect(await worth(alice, id, '2029-01-01')).toBe(1_17_165_94)
  })

  test('the history starts with what it cost, unless it was bought this month', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const old = await add(alice, gold, { investedCents: 90_000_00, boughtOn: '2024-02-10' })
    expect(await points(alice, old)).toEqual([
      ['2024-02-10', 90_000_00],
      [TODAY, 1_20_000_00],
    ])
    const fresh = await add(alice, gold, { investedCents: 90_000_00, boughtOn: '2026-12-01' })
    expect(await points(alice, fresh)).toEqual([[TODAY, 1_20_000_00]])
  })

  test('refuses what makes no sense', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const refused = async (asset: typeof gold | typeof fd | typeof fund, more: object, why: RegExp) =>
      await expect(add(alice, asset, more)).rejects.toThrow(why)
    await refused(gold, { name: '  ' }, /empty/)
    await refused(gold, { valueCents: -1 }, /valid amount/)
    await refused(gold, { valueCents: 10.5 }, /valid amount/)
    await refused(gold, { valueCents: 100_000_000_001 }, /valid amount/)
    await refused(gold, { valueCents: undefined }, /what you paid and when/)
    await refused(gold, { valueCents: undefined, investedCents: 100 }, /what you paid and when/)
    await refused(gold, { date: '2026-12-17' }, /future/)
    await refused(gold, { boughtOn: '2027-01-01' }, /future/)
    await refused(gold, { boughtOn: '2026-02-30' }, /valid date/)
    await refused(fd, { ratePercent: 101 }, /yearly rate/)
    await refused(fd, { ratePercent: Number.NaN }, /yearly rate/)
    await refused(fd, { maturesOn: '2025-12-15' }, /mature after/)
    await refused(fund, { units: 0 }, /how many/)
    await refused(fund, { unitPrice: undefined }, /the price/)
    await refused(fund, { ratePercent: 5 }, /by its price/)
    await refused(fund, { units: 1e9, unitPrice: 1e9 }, /valid amount/)
    await expect(t.mutation(api.assets.create, gold)).rejects.toThrow(/Sign in/)
    expect((await alice.query(api.assets.overview, { today: TODAY })).assets).toEqual([])
  })
})

describe('changing what it’s worth', () => {
  test('many at once; a month keeps its last value', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const a = await add(alice, gold, { date: '2026-11-20' })
    const b = await add(alice, fund, { date: '2026-11-20' })
    await alice.mutation(api.assets.setValues, {
      date: '2026-12-02',
      values: [
        { assetId: a, valueCents: 1_30_000_00 },
        { assetId: b, unitPrice: 55.5 },
      ],
    })
    await set(alice, a, 1_35_000_00)
    expect(await points(alice, a)).toEqual([
      ['2026-11-20', 1_20_000_00],
      [TODAY, 1_35_000_00],
    ])
    expect((await get(alice, b)).asset).toMatchObject({ valueCents: 5_550_00, unitPrice: 55.5 })
    // A total for one counted in units sets its price.
    await set(alice, b, 6_000_00)
    expect((await get(alice, b)).asset).toMatchObject({ valueCents: 6_000_00, unitPrice: 60 })
  })

  test('a past value only fills in the history, and can be taken out', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const id = await add(alice, gold)
    await set(alice, id, 1_00_000_00, '2026-06-30')
    expect(await worth(alice, id)).toBe(1_20_000_00)
    await expect(set(alice, id, 5, '2026-12-01')).rejects.toThrow(/newer value in December 2026/)
    const { values } = await get(alice, id)
    expect(values.map((v) => v.valueCents)).toEqual([1_00_000_00, 1_20_000_00])
    await expect(
      alice.mutation(api.assets.removeValue, { valueId: values[1].id }),
    ).rejects.toThrow(/latest/)
    await alice.mutation(api.assets.removeValue, { valueId: values[0].id })
    expect(await points(alice, id)).toEqual([[TODAY, 1_20_000_00]])
  })

  test('one bad value saves none of them', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const a = await add(alice, gold)
    const b = await add(alice, gold, { boughtOn: '2026-12-10', investedCents: 1 })
    await expect(
      alice.mutation(api.assets.setValues, {
        date: '2026-12-05',
        values: [
          { assetId: a, valueCents: 1 },
          { assetId: b, valueCents: 1 },
        ],
      }),
    ).rejects.toThrow()
    expect(await worth(alice, a)).toBe(1_20_000_00)
  })

  test('from a value set by hand, a deposit’s interest carries on', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const id = await add(alice, fd)
    await set(alice, id, 2_00_000_00)
    expect(await worth(alice, id)).toBe(2_00_000_00)
    expect(await worth(alice, id, '2027-12-15')).toBe(2_16_486_43)
  })
})

describe('money in and out', () => {
  test('moves the value and what you’ve put in together', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const id = await add(alice, gold, { investedCents: 80_000_00 })
    const move = (direction: 'in' | 'out', amountCents: number) =>
      alice.mutation(api.assets.move, { assetId: id, direction, amountCents, date: TODAY })
    await move('in', 30_000_00)
    expect((await get(alice, id)).asset).toMatchObject({
      valueCents: 1_50_000_00,
      investedCents: 1_10_000_00,
    })
    // A third of it out takes a third of the cost.
    await move('out', 50_000_00)
    expect((await get(alice, id)).asset).toMatchObject({
      valueCents: 1_00_000_00,
      investedCents: 73_333_33,
    })
    await expect(move('out', 1_00_000_00)).rejects.toThrow(/sold instead/)
    await expect(move('in', 0)).rejects.toThrow(/greater than zero/)
  })

  test('units come and go at the price paid', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const id = await add(alice, fund)
    const move = (direction: 'in' | 'out', units: number | undefined, amountCents: number) =>
      alice.mutation(api.assets.move, { assetId: id, direction, units, amountCents, date: TODAY })
    await move('in', 50, 3_000_00)
    expect((await get(alice, id)).asset).toMatchObject({
      units: 150,
      unitPrice: 60,
      valueCents: 9_000_00,
      investedCents: 7_000_00,
    })
    await move('out', 75, 6_000_00)
    expect((await get(alice, id)).asset).toMatchObject({
      units: 75,
      unitPrice: 80,
      valueCents: 6_000_00,
      investedCents: 3_500_00,
    })
    await expect(move('out', 75, 100)).rejects.toThrow(/sold instead/)
    await expect(move('in', undefined, 100)).rejects.toThrow(/how many/)
  })

  test('adding interest earned so far first, and not to an unknown cost', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const id = await add(alice, fd)
    const args = { direction: 'in' as const, amountCents: 1_000_00 }
    await expect(
      alice.mutation(api.assets.move, { assetId: id, ...args, date: '2025-12-01' }),
    ).rejects.toThrow(/newer value/)
    await alice.mutation(api.assets.move, { assetId: id, ...args, date: TODAY })
    expect(await worth(alice, id)).toBe(1_09_243_22)
    const unknown = await add(alice, gold)
    await alice.mutation(api.assets.move, { assetId: unknown, ...args, date: TODAY })
    expect((await get(alice, unknown)).asset.investedCents).toBeNull()
  })
})

describe('editing', () => {
  const edit = async (user: User, assetId: Id<'assets'>, more: object) => {
    const { asset } = await get(user, assetId)
    await user.mutation(api.assets.update, {
      assetId,
      name: asset.name,
      kind: asset.kind,
      investedCents: asset.investedCents ?? undefined,
      boughtOn: asset.boughtOn ?? undefined,
      ratePercent: asset.ratePercent ?? undefined,
      maturesOn: asset.maturesOn ?? undefined,
      ...more,
    })
  }

  test('a deposit’s terms change what it’s worth', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const id = await add(alice, fd)
    await edit(alice, id, { ratePercent: undefined })
    expect(await worth(alice, id)).toBe(1_00_000_00)
    await edit(alice, id, { investedCents: 2_00_000_00, ratePercent: 8, boughtOn: '2024-12-15' })
    expect(await points(alice, id)).toEqual([['2024-12-15', 2_00_000_00]])
    expect(await worth(alice, id)).toBe(2_34_331_88)
    // Nothing else says what it's worth, so the cost has to stay.
    await expect(edit(alice, id, { investedCents: undefined })).rejects.toThrow(/what you paid/)
    expect(await worth(alice, id)).toBe(2_34_331_88)
  })

  test('a corrected cost moves where the history starts, not the value', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const id = await add(alice, gold, { investedCents: 90_000_00, boughtOn: '2025-03-10' })
    await alice.mutation(api.assets.move, {
      assetId: id,
      direction: 'in',
      amountCents: 10_000_00,
      date: TODAY,
    })
    // 100,000 in all now; the first 90,000 was really 85,000.
    await edit(alice, id, { investedCents: 95_000_00, boughtOn: '2025-04-10' })
    expect(await points(alice, id)).toEqual([
      ['2025-04-10', 85_000_00],
      [TODAY, 1_30_000_00],
    ])
    await edit(alice, id, { investedCents: undefined, boughtOn: undefined })
    expect(await points(alice, id)).toEqual([[TODAY, 1_30_000_00]])
    await set(alice, id, 1, '2026-01-05')
    await expect(edit(alice, id, { investedCents: 1, boughtOn: '2026-02-01' })).rejects.toThrow(
      /before that day/,
    )
  })

  test('corrected units keep the price', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const id = await add(alice, fund)
    await edit(alice, id, { units: 120, name: 'Nifty fund' })
    const { asset, values } = await get(alice, id)
    expect(asset).toMatchObject({ name: 'Nifty fund', units: 120, valueCents: 6_000_00 })
    expect(values.map((v) => v.valueCents)).toEqual([6_000_00])
  })
})

describe('selling and deleting', () => {
  test('a sold asset keeps what it went for, takes no more values, and can come back', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const id = await add(alice, gold, { investedCents: 90_000_00, boughtOn: '2026-10-01' })
    const sell = (date: string) =>
      alice.mutation(api.assets.sell, { assetId: id, date, amountCents: 1_25_000_00 })
    await expect(sell('2026-09-30')).rejects.toThrow(/before you got/)
    await sell('2026-12-14')
    expect((await get(alice, id)).asset).toMatchObject({
      valueCents: 1_25_000_00,
      sold: { date: '2026-12-14', amountCents: 1_25_000_00 },
    })
    await expect(set(alice, id, 1)).rejects.toThrow(/sold/)
    await expect(sell(TODAY)).rejects.toThrow(/sold/)
    const history = await alice.query(api.assets.history, {
      today: TODAY,
      currency: 'INR',
      months: 12,
    })
    // 30 and 60 of the 75 days from its cost to today's value, then sold.
    expect(history.slice(-3).map((p) => p.valueCents)).toEqual([1_02_000_00, 1_14_000_00, 0])
    await alice.mutation(api.assets.unsell, { assetId: id })
    expect(await worth(alice, id)).toBe(1_20_000_00)
  })

  test('deleting takes the history too', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const id = await add(alice, gold, { investedCents: 1, boughtOn: '2024-01-01' })
    const other = await add(alice, gold)
    await alice.mutation(api.assets.remove, { assetId: id })
    expect(await alice.query(api.assets.get, { assetId: id, today: TODAY })).toBeNull()
    const left = await t.run(async (ctx) => await ctx.db.query('assetValues').collect())
    expect(left.map((v) => v.assetId)).toEqual([other])
  })
})

test('the total over time adds up each month end, in one currency', async () => {
  const t = setup()
  const alice = as(t, 'Alice')
  const a = await add(alice, gold, { investedCents: 50_000_00, boughtOn: '2023-01-01' })
  await set(alice, a, 70_000_00, '2026-10-10')
  await add(alice, fd)
  await add(alice, gold, { currency: 'USD' })
  const points = await alice.query(api.assets.history, { today: TODAY, currency: 'INR', months: 12 })
  expect(points).toHaveLength(13)
  // Gold is on its way from 50,000 before the window to 70,000 in October
  // (1,095 of 1,378 days); the deposit is 16 days in:
  // 100,000 × 1.02^(4 × 16/365).
  expect(points[0]).toEqual({ date: '2025-12-31', valueCents: 6589260 + 1_00_347_83 })
  expect(points.at(-2)!.valueCents).toBeGreaterThan(70_000_00 + 1_07_000_00)
  expect(points.at(-1)).toEqual({ date: TODAY, valueCents: 1_20_000_00 + 1_08_243_22 })
})

test('someone else can’t see or change your assets', async () => {
  const t = setup()
  const alice = as(t, 'Alice')
  const mallory = as(t, 'Mallory')
  const id = await add(alice, gold)
  const [{ id: valueId }] = (await get(alice, id)).values
  const hers = { assetId: id, date: TODAY }
  const no = /doesn’t exist/
  expect(await mallory.query(api.assets.get, { assetId: id, today: TODAY })).toBeNull()
  expect(await mallory.query(api.assets.get, { assetId: 'nope', today: TODAY })).toBeNull()
  expect((await mallory.query(api.assets.overview, { today: TODAY })).assets).toEqual([])
  const history = await mallory.query(api.assets.history, {
    today: TODAY,
    currency: 'INR',
    months: 12,
  })
  expect(history.every((p) => p.valueCents === 0)).toBe(true)
  await expect(set(mallory, id, 1)).rejects.toThrow(no)
  await expect(
    mallory.mutation(api.assets.update, { assetId: id, name: 'X', kind: 'gold' }),
  ).rejects.toThrow(no)
  await expect(
    mallory.mutation(api.assets.move, { ...hers, direction: 'in', amountCents: 1 }),
  ).rejects.toThrow(no)
  await expect(mallory.mutation(api.assets.sell, { ...hers, amountCents: 1 })).rejects.toThrow(no)
  await expect(mallory.mutation(api.assets.unsell, { assetId: id })).rejects.toThrow(no)
  await expect(mallory.mutation(api.assets.remove, { assetId: id })).rejects.toThrow(no)
  await expect(mallory.mutation(api.assets.removeValue, { valueId })).rejects.toThrow(no)
  expect(await worth(alice, id)).toBe(1_20_000_00)
})
