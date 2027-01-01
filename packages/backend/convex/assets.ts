import { ConvexError, v } from 'convex/values'

import {
  ASSET_HELD_AT_MAX,
  ASSET_NAME_MAX,
  ASSET_NOTE_MAX,
  grow,
  MAX_ASSET_CENTS,
  MAX_ASSETS,
  MAX_RATE,
  MAX_UNITS,
  MIN_RATE,
  monthEnds,
  unitsValueCents,
  valueOn,
  type Growth,
} from '@settlr/shared/assets'
import { formatMonth } from '@settlr/shared/format'
import type { Doc, Id } from './_generated/dataModel'
import { mutation, query, type MutationCtx, type QueryCtx } from './_generated/server'
import { requireUser } from './lib/auth'
import { banksOf } from './lib/banks'
import * as input from './lib/input'
import { assetKind, currency } from './lib/validators'

// Assets: what you own, besides your bank accounts (banks.ts), which the
// overview lists with them. Each has the value you last set, and may move by
// itself from there at a yearly rate; the math is packages/shared/src/assets.ts.
// `assetValues` keeps one value a month for the history. Private to their
// owner, and free.

const growthOf = (asset: Doc<'assets'>): Growth & { soldOn?: string } => ({
  kind: asset.kind,
  ratePercent: asset.ratePercent,
  maturesOn: asset.maturesOn,
  soldOn: asset.sold?.date,
})

/** What it's worth on `date`, from the last value set (one set after it counts as is). */
function worth(asset: Doc<'assets'>, date: string) {
  return grow({ date: asset.valuedOn, valueCents: asset.valueCents }, growthOf(asset), date)
}

function assetView(asset: Doc<'assets'>, today: string) {
  return {
    id: asset._id,
    name: asset.name,
    kind: asset.kind,
    currency: asset.currency,
    /** Today's; what it went for once it's sold. */
    valueCents: asset.sold ? asset.sold.amountCents : worth(asset, today),
    valuedOn: asset.valuedOn,
    units: asset.units ?? null,
    unitPrice: asset.unitPrice ?? null,
    investedCents: asset.investedCents ?? null,
    boughtOn: asset.boughtOn ?? null,
    ratePercent: asset.ratePercent ?? null,
    maturesOn: asset.maturesOn ?? null,
    heldAt: asset.heldAt ?? null,
    note: asset.note ?? null,
    sold: asset.sold ?? null,
  }
}

async function assetsOf(ctx: QueryCtx, userId: string) {
  return await ctx.db
    .query('assets')
    .withIndex('by_userId', (q) => q.eq('userId', userId))
    .take(MAX_ASSETS)
}

/** Everything you own, worth what it is `today`, and your bank accounts. */
export const overview = query({
  args: { today: v.string() },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const today = input.isoDate(args.today)
    const [assets, banks] = await Promise.all([assetsOf(ctx, userId), banksOf(ctx, userId)])
    return {
      assets: assets
        .map((asset) => assetView(asset, today))
        .sort((a, b) => b.valueCents - a.valueCents || a.name.localeCompare(b.name, 'en')),
      banks: banks.map((bank) => ({
        id: bank._id,
        name: bank.name,
        last4: bank.last4 ?? null,
        currency: bank.currency,
        balanceCents: bank.balanceCents,
      })),
    }
  },
})

/**
 * What your assets in one currency came to at the end of each of the last
 * `months` months, and today. Bank accounts aren't in it: they only keep
 * the balance they have now.
 */
export const history = query({
  args: { today: v.string(), currency, months: v.union(v.literal(12), v.literal(60)) },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const dates = monthEnds(input.isoDate(args.today), args.months)
    const firstMonth = dates[0].slice(0, 7)
    const assets = (await assetsOf(ctx, userId)).filter((a) => a.currency === args.currency)
    const totals = dates.map(() => 0)
    await Promise.all(
      assets.map(async (asset) => {
        const [before, since] = await Promise.all([
          ctx.db
            .query('assetValues')
            .withIndex('by_assetId_and_month', (q) =>
              q.eq('assetId', asset._id).lt('month', firstMonth),
            )
            .order('desc')
            .first(),
          ctx.db
            .query('assetValues')
            .withIndex('by_assetId_and_month', (q) =>
              q.eq('assetId', asset._id).gte('month', firstMonth),
            )
            // One a month, and none past today's (or tomorrow's) month.
            .take(args.months + 3),
        ])
        const values = before ? [before, ...since] : since
        dates.forEach((date, i) => {
          totals[i] += valueOn(growthOf(asset), values, date)
        })
      }),
    )
    return dates.map((date, i) => ({ date, valueCents: totals[i] }))
  },
})

// One a month, so this is 40 years of them.
const MAX_VALUES = 480

/** One asset with the values set for it, oldest first. Null if it's missing or not yours. */
export const get = query({
  args: { assetId: v.string(), today: v.string() },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const today = input.isoDate(args.today)
    const id = ctx.db.normalizeId('assets', args.assetId)
    const asset = id ? await ctx.db.get('assets', id) : null
    if (!asset || asset.userId !== userId) return null
    const values = await ctx.db
      .query('assetValues')
      .withIndex('by_assetId_and_month', (q) => q.eq('assetId', asset._id))
      .order('desc')
      .take(MAX_VALUES)
    return {
      asset: assetView(asset, today),
      values: values.reverse().map((value) => ({
        id: value._id,
        date: value.date,
        valueCents: value.valueCents,
        bought: value.bought ?? false,
      })),
    }
  },
})

function cents(value: number, label: string) {
  if (!Number.isInteger(value) || value < 0 || value > MAX_ASSET_CENTS) {
    throw new ConvexError(`Enter a valid amount for ${label}.`)
  }
  return value
}

function positive(value: number, label: string, max: number) {
  if (!Number.isFinite(value) || value <= 0 || value > max) {
    throw new ConvexError(`Enter a valid number for ${label}.`)
  }
  return value
}

/** A day that has come, wherever the viewer is (theirs can be a day ahead of UTC). */
function pastDay(date: string) {
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)
  if (input.isoDate(date) > tomorrow) throw new ConvexError('That date is in the future.')
  if (date < '1900-01-01') throw new ConvexError('Enter a valid date.')
  return date
}

function unitsWorth(units: number, unitPrice: number) {
  return cents(unitsValueCents(units, unitPrice), 'the value')
}

// What adding and editing both take. Left out means none.
const details = {
  name: v.string(),
  kind: assetKind,
  investedCents: v.optional(v.number()),
  boughtOn: v.optional(v.string()),
  ratePercent: v.optional(v.number()),
  maturesOn: v.optional(v.string()),
  heldAt: v.optional(v.string()),
  note: v.optional(v.string()),
}

type Details = {
  name: string
  kind: Doc<'assets'>['kind']
  investedCents?: number
  boughtOn?: string
  ratePercent?: number
  maturesOn?: string
  heldAt?: string
  note?: string
}

function checked(args: Details, units: number | undefined) {
  const { ratePercent, maturesOn } = args
  if (ratePercent !== undefined) {
    if (!Number.isFinite(ratePercent) || ratePercent < MIN_RATE || ratePercent > MAX_RATE) {
      throw new ConvexError(`Enter a yearly rate between ${MIN_RATE}% and ${MAX_RATE}%.`)
    }
    if (units !== undefined) {
      throw new ConvexError('Something counted in units goes by its price, not a yearly rate.')
    }
  }
  if (maturesOn !== undefined) {
    input.isoDate(maturesOn)
    if (args.boughtOn && maturesOn <= args.boughtOn) {
      throw new ConvexError('It has to mature after the day it started.')
    }
  }
  return {
    name: input.text(args.name, 'Name', ASSET_NAME_MAX),
    kind: args.kind,
    investedCents:
      args.investedCents === undefined ? undefined : cents(args.investedCents, 'what you paid'),
    boughtOn: args.boughtOn === undefined ? undefined : pastDay(args.boughtOn),
    // No change is the same as no rate.
    ratePercent: ratePercent || undefined,
    maturesOn,
    heldAt: input.optionalText(args.heldAt, 'Held at', ASSET_HELD_AT_MAX),
    note: input.optionalText(args.note, 'Note', ASSET_NOTE_MAX),
  }
}

async function requireAsset(ctx: QueryCtx, userId: string, assetId: Id<'assets'>) {
  const asset = await ctx.db.get('assets', assetId)
  if (!asset || asset.userId !== userId) throw new ConvexError('That asset doesn’t exist.')
  return asset
}

/** One still yours to change the value of. */
async function requireOwned(ctx: QueryCtx, userId: string, assetId: Id<'assets'>) {
  const asset = await requireAsset(ctx, userId, assetId)
  if (asset.sold) throw new ConvexError(`You’ve marked ${asset.name} as sold.`)
  return asset
}

async function valueIn(ctx: QueryCtx, assetId: Id<'assets'>, month: string) {
  return await ctx.db
    .query('assetValues')
    .withIndex('by_assetId_and_month', (q) => q.eq('assetId', assetId).eq('month', month))
    .first()
}

/** Keeps what an asset was worth on `date`, as that month's value. */
async function keepValue(
  ctx: MutationCtx,
  asset: { _id: Id<'assets'>; userId: string },
  date: string,
  valueCents: number,
) {
  const month = date.slice(0, 7)
  const existing = await valueIn(ctx, asset._id, month)
  if (!existing) {
    await ctx.db.insert('assetValues', {
      userId: asset.userId,
      assetId: asset._id,
      month,
      date,
      valueCents,
    })
    return
  }
  if (existing.date > date) {
    throw new ConvexError(`There’s already a newer value in ${formatMonth(month)}.`)
  }
  await ctx.db.patch('assetValues', existing._id, { date, valueCents, bought: undefined })
}

/**
 * Adds an asset. What it's worth is `units` × `unitPrice`, or `valueCents`,
 * on `date` (the viewer's today); or neither, for something worth what was
 * paid on the day it was bought, like a fixed deposit, whose interest
 * counts from there.
 */
export const create = mutation({
  args: {
    ...details,
    currency,
    date: v.string(),
    valueCents: v.optional(v.number()),
    units: v.optional(v.number()),
    unitPrice: v.optional(v.number()),
  },
  handler: async (ctx, args): Promise<Id<'assets'>> => {
    const { userId } = await requireUser(ctx)
    const date = pastDay(args.date)
    let units: number | undefined
    let unitPrice: number | undefined
    let valueCents = args.valueCents
    if (args.units !== undefined || args.unitPrice !== undefined) {
      units = positive(args.units ?? 0, 'how many you have', MAX_UNITS)
      unitPrice = positive(args.unitPrice ?? 0, 'the price', MAX_ASSET_CENTS / 100)
      valueCents = unitsWorth(units, unitPrice)
    }
    const fields = checked(args, units)
    const { investedCents, boughtOn } = fields
    let valuedOn = date
    if (valueCents === undefined) {
      if (investedCents === undefined || boughtOn === undefined) {
        throw new ConvexError('Enter what it’s worth, or what you paid and when.')
      }
      valueCents = investedCents
      valuedOn = boughtOn
    }
    if (boughtOn && boughtOn > valuedOn) throw new ConvexError('That date is in the future.')
    const count = (await assetsOf(ctx, userId)).length
    if (count >= MAX_ASSETS) throw new ConvexError(`You can add up to ${MAX_ASSETS} assets.`)

    const assetId = await ctx.db.insert('assets', {
      userId,
      ...fields,
      currency: args.currency,
      valueCents: cents(valueCents, 'the value'),
      valuedOn,
      units,
      unitPrice,
    })
    const asset = { _id: assetId, userId }
    if (args.valueCents !== undefined || units !== undefined) {
      await keepValue(ctx, asset, valuedOn, valueCents)
    }
    await keepCost(ctx, asset, undefined, fields)
    return assetId
  },
})

/**
 * Keeps the history's first point, what it cost the day you got it, in step
 * with the two fields. It moves by as much as the cost did, since money
 * added later is in `investedCents` too. A value you set that month wins.
 */
async function keepCost(
  ctx: MutationCtx,
  asset: { _id: Id<'assets'>; userId: string },
  before: { investedCents?: number; boughtOn?: string } | undefined,
  after: { investedCents?: number; boughtOn?: string },
) {
  if (
    before &&
    before.investedCents === after.investedCents &&
    before.boughtOn === after.boughtOn
  ) {
    return
  }
  const saved = before?.boughtOn ? await valueIn(ctx, asset._id, before.boughtOn.slice(0, 7)) : null
  const old = saved?.bought ? saved : null
  if (old) await ctx.db.delete('assetValues', old._id)
  if (after.boughtOn === undefined || after.investedCents === undefined) return
  const month = after.boughtOn.slice(0, 7)
  if (await valueIn(ctx, asset._id, month)) return
  await ctx.db.insert('assetValues', {
    userId: asset.userId,
    assetId: asset._id,
    month,
    date: after.boughtOn,
    valueCents: old
      ? Math.max(0, old.valueCents + after.investedCents - (before?.investedCents ?? 0))
      : after.investedCents,
    bought: true,
  })
}

/**
 * Edits what an asset is, not what it's worth (`setValues`), except that
 * correcting `units` keeps the price. The currency stays.
 */
export const update = mutation({
  args: { assetId: v.id('assets'), ...details, units: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const asset = await requireAsset(ctx, userId, args.assetId)
    const fields = checked(args, asset.units)
    if (fields.boughtOn && fields.boughtOn !== asset.boughtOn) {
      const first = ctx.db
        .query('assetValues')
        .withIndex('by_assetId_and_month', (q) => q.eq('assetId', asset._id))
      for (const value of await first.take(2)) {
        if (!value.bought && value.date < fields.boughtOn) {
          throw new ConvexError('You’ve set a value for it before that day.')
        }
      }
    }
    await ctx.db.patch('assets', asset._id, fields)
    await keepCost(ctx, asset, asset, fields)

    if (asset.unitPrice !== undefined && args.units !== undefined && args.units !== asset.units) {
      const units = positive(args.units, 'how many you have', MAX_UNITS)
      const valueCents = unitsWorth(units, asset.unitPrice)
      await ctx.db.patch('assets', asset._id, { units, valueCents })
      const latest = await valueIn(ctx, asset._id, asset.valuedOn.slice(0, 7))
      if (latest && !latest.bought) await ctx.db.patch('assetValues', latest._id, { valueCents })
      return null
    }
    // With no value ever set, it's worth what it cost: follow the change.
    const latest = await ctx.db
      .query('assetValues')
      .withIndex('by_assetId_and_month', (q) => q.eq('assetId', asset._id))
      .order('desc')
      .first()
    if (!latest) throw new ConvexError('Enter what you paid and when, or set its value first.')
    if (latest.bought) {
      await ctx.db.patch('assets', asset._id, {
        valueCents: latest.valueCents,
        valuedOn: latest.date,
      })
    }
    return null
  },
})

/**
 * Sets what assets are worth on `date`, one or many at once: a total, or a
 * price for one counted in units. A date before the latest value only fills
 * in the history.
 */
export const setValues = mutation({
  args: {
    date: v.string(),
    values: v.array(
      v.object({
        assetId: v.id('assets'),
        valueCents: v.optional(v.number()),
        unitPrice: v.optional(v.number()),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const date = pastDay(args.date)
    if (args.values.length > MAX_ASSETS) throw new ConvexError('That’s too many at once.')
    for (const value of args.values) {
      const asset = await requireOwned(ctx, userId, value.assetId)
      if (asset.boughtOn && date < asset.boughtOn) {
        throw new ConvexError(`That’s before you got ${asset.name}.`)
      }
      let unitPrice: number | undefined
      let valueCents: number
      if (value.unitPrice !== undefined && asset.units !== undefined) {
        unitPrice = positive(value.unitPrice, 'the price', MAX_ASSET_CENTS / 100)
        valueCents = unitsWorth(asset.units, unitPrice)
      } else if (value.valueCents !== undefined) {
        valueCents = cents(value.valueCents, asset.name)
        unitPrice = asset.units && valueCents / 100 / asset.units
      } else throw new ConvexError(`Enter what ${asset.name} is worth.`)
      await keepValue(ctx, asset, date, valueCents)
      if (date >= asset.valuedOn) {
        await ctx.db.patch('assets', asset._id, { valueCents, valuedOn: date, unitPrice })
      }
    }
    return null
  },
})

/** Takes a value out of the history. The latest is what it's worth, so that one is set instead. */
export const removeValue = mutation({
  args: { valueId: v.id('assetValues') },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const value = await ctx.db.get('assetValues', args.valueId)
    if (!value || value.userId !== userId) throw new ConvexError('That value doesn’t exist.')
    const asset = await requireAsset(ctx, userId, value.assetId)
    if (value.date >= asset.valuedOn) {
      throw new ConvexError('That’s its latest value. Update the value instead.')
    }
    await ctx.db.delete('assetValues', value._id)
    return null
  },
})

/**
 * Money put into an asset or taken out of it (a SIP, a PF contribution,
 * selling some shares): its value and what you've put in both move, so it
 * doesn't look like a gain or a loss. `units` go with the amount for one
 * counted in units, at the price that makes.
 */
export const move = mutation({
  args: {
    assetId: v.id('assets'),
    direction: v.union(v.literal('in'), v.literal('out')),
    amountCents: v.number(),
    units: v.optional(v.number()),
    date: v.string(),
  },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const asset = await requireOwned(ctx, userId, args.assetId)
    const date = pastDay(args.date)
    if (date < asset.valuedOn) {
      throw new ConvexError('It has a newer value than that day. Use a later date.')
    }
    const amountCents = cents(args.amountCents, 'the amount')
    if (amountCents === 0) throw new ConvexError('Enter an amount greater than zero.')
    const adding = args.direction === 'in'
    const before = worth(asset, date)

    let units = asset.units
    let unitPrice = asset.unitPrice
    let valueCents: number
    // How much of what you had is leaving.
    let share: number
    if (units !== undefined) {
      const moved = positive(args.units ?? 0, 'how many', MAX_UNITS)
      if (!adding && moved >= units) {
        throw new ConvexError('That’s all of it. Mark it as sold instead.')
      }
      share = moved / units
      // toFixed: 0.3 − 0.1 is 0.19999999999999998.
      units = Number((adding ? units + moved : units - moved).toFixed(8))
      positive(units, 'how many', MAX_UNITS)
      unitPrice = amountCents / 100 / moved
      valueCents = unitsWorth(units, unitPrice)
    } else {
      if (!adding && amountCents >= before) {
        throw new ConvexError('That’s all of it. Mark it as sold instead.')
      }
      share = before > 0 ? amountCents / before : 0
      valueCents = cents(adding ? before + amountCents : before - amountCents, 'the value')
    }
    const invested = asset.investedCents
    await ctx.db.patch('assets', asset._id, {
      valueCents,
      valuedOn: date,
      units,
      unitPrice,
      // Not knowing what the rest cost, adding to it doesn't tell.
      investedCents:
        invested === undefined
          ? undefined
          : adding
            ? cents(invested + amountCents, 'what you’ve put in')
            : Math.round(invested * (1 - share)),
    })
    await keepValue(ctx, asset, date, valueCents)
    return null
  },
})

/** Marks an asset as sold: it leaves the totals and keeps what it went for. */
export const sell = mutation({
  args: { assetId: v.id('assets'), date: v.string(), amountCents: v.number() },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const asset = await requireOwned(ctx, userId, args.assetId)
    const date = pastDay(args.date)
    if (asset.boughtOn && date < asset.boughtOn) {
      throw new ConvexError(`That’s before you got ${asset.name}.`)
    }
    await ctx.db.patch('assets', asset._id, {
      sold: { date, amountCents: cents(args.amountCents, 'what it sold for') },
    })
    return null
  },
})

/** Takes a sale back: it's yours again, worth what it was. */
export const unsell = mutation({
  args: { assetId: v.id('assets') },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const asset = await requireAsset(ctx, userId, args.assetId)
    await ctx.db.patch('assets', asset._id, { sold: undefined })
    return null
  },
})

/** Deletes an asset and its history. */
export const remove = mutation({
  args: { assetId: v.id('assets') },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const asset = await requireAsset(ctx, userId, args.assetId)
    // One a month since 1900 at the very most, so one transaction holds them.
    const values = ctx.db
      .query('assetValues')
      .withIndex('by_assetId_and_month', (q) => q.eq('assetId', asset._id))
    for await (const value of values) await ctx.db.delete('assetValues', value._id)
    await ctx.db.delete('assets', asset._id)
    return null
  },
})
