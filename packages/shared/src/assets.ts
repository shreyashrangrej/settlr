import { parseBalanceToCents } from './banks'
import type { Currency } from './schemas'

// Assets (convex/assets.ts): what you own, each with a value you set from
// time to time. An asset can also have a yearly rate (a fixed deposit's
// interest, a car losing value), and then its value moves by itself between
// the times you set it. Dates are `YYYY-MM-DD`, months `YYYY-MM`.

// In the order pickers list them ('other' last). Clients must cope with a
// kind they don't know: show it as 'other'.
export const ASSET_KINDS = [
  'cash',
  'deposit',
  'fund',
  'stocks',
  'retirement',
  'gold',
  'property',
  'vehicle',
  'crypto',
  'valuables',
  'other',
] as const
export type AssetKind = (typeof ASSET_KINDS)[number]

export type KindInfo = {
  label: string
  /** What the picker says is in it. */
  hint: string
  /** An example name, for the form. */
  example: string
  /** What one unit is called, for kinds counted in units. */
  unit?: string
  /** An example of who holds it, for kinds somebody does. */
  heldAt?: string
}

export const KIND_INFO: Record<AssetKind, KindInfo> = {
  cash: { label: 'Cash', hint: 'At home, in a wallet', example: 'Emergency cash' },
  deposit: {
    label: 'Fixed deposit',
    hint: 'FD, RD, bonds',
    example: 'HDFC FD',
    heldAt: 'HDFC Bank',
  },
  fund: {
    label: 'Mutual fund',
    hint: 'Funds, ETFs, SIPs',
    example: 'Nifty 50 index fund',
    unit: 'unit',
    heldAt: 'Groww',
  },
  stocks: {
    label: 'Stocks',
    hint: 'Shares, ESOPs',
    example: 'Infosys',
    unit: 'share',
    heldAt: 'Zerodha',
  },
  retirement: {
    label: 'Retirement',
    hint: 'EPF, PPF, NPS, 401(k)',
    example: 'EPF',
    heldAt: 'EPFO',
  },
  gold: {
    label: 'Gold & silver',
    hint: 'Jewellery, coins, SGB',
    example: 'Gold coins',
    unit: 'gram',
    heldAt: 'Bank locker',
  },
  property: { label: 'Property', hint: 'House, flat, land', example: 'Flat in Pune' },
  vehicle: { label: 'Vehicle', hint: 'Car, bike', example: 'Honda City' },
  crypto: {
    label: 'Crypto',
    hint: 'Bitcoin, Ether',
    example: 'Bitcoin',
    unit: 'coin',
    heldAt: 'CoinDCX',
  },
  valuables: {
    label: 'Valuables',
    hint: 'Laptop, watch, art',
    example: 'MacBook Pro',
  },
  other: { label: 'Something else', hint: 'Anything you own', example: 'Loan to a friend' },
}

export function isAssetKind(value: string): value is AssetKind {
  return (ASSET_KINDS as ReadonlyArray<string>).includes(value)
}

export const ASSET_NAME_MAX = 60
export const ASSET_HELD_AT_MAX = 60
export const ASSET_NOTE_MAX = 500
export const MAX_ASSETS = 200
/** 1,000,000,000.00, like a bank balance. */
export const MAX_ASSET_CENTS = 100_000_000_000
export const MAX_UNITS = 1_000_000_000
export const MIN_RATE = -90
export const MAX_RATE = 100
/** After this many days a value set by hand is worth checking again. */
export const STALE_DAYS = 45

/** How an asset's value moves by itself. */
export type Growth = {
  kind: AssetKind
  /** Percent a year, below zero for something losing value. */
  ratePercent?: number | null
  /** Interest stops here. */
  maturesOn?: string | null
}

/** What it was worth on a day, as you set it. */
export type Valuation = { date: string; valueCents: number }

const DAY = 86_400_000

export function daysBetween(from: string, to: string) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY)
}

/** `valuation` carried forward to `date` at the asset's rate; unchanged without one. */
export function grow(valuation: Valuation, asset: Growth, date: string) {
  if (!asset.ratePercent) return valuation.valueCents
  const until = asset.maturesOn && asset.maturesOn < date ? asset.maturesOn : date
  const years = daysBetween(valuation.date, until) / 365
  if (years <= 0) return valuation.valueCents
  const rate = asset.ratePercent / 100
  // Banks add a deposit's interest every quarter; anything else is a yearly change.
  const factor = asset.kind === 'deposit' ? (1 + rate / 4) ** (4 * years) : (1 + rate) ** years
  return Math.min(Math.round(valuation.valueCents * factor), MAX_ASSET_CENTS)
}

/**
 * What an asset was worth on `date`, from its valuations (oldest first):
 * nothing before the first, or once it's been sold. Between two of them it's
 * on the straight line from one to the other, as charts draw it, unless the
 * asset has a rate to go by.
 */
export function valueOn(
  asset: Growth & { soldOn?: string | null },
  valuations: ReadonlyArray<Valuation>,
  date: string,
) {
  if (asset.soldOn && asset.soldOn <= date) return 0
  let last: Valuation | undefined
  let next: Valuation | undefined
  for (const valuation of valuations) {
    if (valuation.date <= date) last = valuation
    else next ??= valuation
  }
  if (!last) return 0
  if (!next || asset.ratePercent) return grow(last, asset, date)
  const along = daysBetween(last.date, date) / daysBetween(last.date, next.date)
  return Math.round(last.valueCents + (next.valueCents - last.valueCents) * along)
}

/** The last day of each of the `months` months before `today`'s, then `today`. */
export function monthEnds(today: string, months: number) {
  const [year, month] = today.split('-').map(Number)
  const ends: Array<string> = []
  for (let back = months; back >= 1; back--) {
    // Day 0 is the last day of the month before.
    ends.push(new Date(Date.UTC(year, month - back, 0)).toISOString().slice(0, 10))
  }
  return [...ends, today]
}

/** What `units` at `unitPrice` (in whole money, e.g. a fund's 45.1234) come to. */
export function unitsValueCents(units: number, unitPrice: number) {
  // toFixed first, so 1.005 (100.4999… cents in floating point) rounds up.
  return Math.round(Number((units * unitPrice * 100).toFixed(4)))
}

/** What it made or lost, and as a percentage; null when the cost isn't known. */
export function gainOf(valueCents: number, investedCents: number | null) {
  if (investedCents === null) return null
  const cents = valueCents - investedCents
  return { cents, percent: investedCents > 0 ? (cents / investedCents) * 100 : null }
}

/** "+12.4%", "−3%". */
export function formatPercent(percent: number) {
  const rounded = Math.round(percent * 10) / 10
  return `${rounded > 0 ? '+' : rounded < 0 ? '−' : ''}${Math.abs(rounded)}%`
}

/** Typed text as a value in cents; zero is fine, below it isn't. */
export function parseValueToCents(input: string): number | null {
  const cents = parseBalanceToCents(input)
  return cents === null || cents < 0 ? null : cents
}

/** Typed text as a quantity or a price per unit: "12.345", "1,200". */
export function parseDecimal(input: string): number | null {
  const text = input.replace(/[,\s]/g, '').replace(/^−/, '-')
  return /^-?(\d+(\.\d*)?|\.\d+)$/.test(text) ? Number(text) : null
}

/** A quantity without trailing zeros: "12.345", "1,200". */
export function formatUnits(units: number) {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 8 }).format(units)
}

/** The currency most of these are in, which the page opens on. */
export function mainCurrency(
  rows: ReadonlyArray<{ currency: Currency }>,
  fallback: Currency = 'INR',
): Currency {
  const counts = new Map<Currency, number>()
  for (const { currency } of rows) counts.set(currency, (counts.get(currency) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? fallback
}

const SCALES: Record<'indian' | 'western', ReadonlyArray<[number, string]>> = {
  indian: [
    [1e7, 'Cr'],
    [1e5, 'L'],
    [1e3, 'K'],
  ],
  western: [
    [1e9, 'B'],
    [1e6, 'M'],
    [1e3, 'K'],
  ],
}
const SYMBOLS: Record<Currency, string> = {
  USD: '$',
  EUR: '€',
  GBP: '£',
  INR: '₹',
  CAD: 'CA$',
  AUD: 'A$',
}

/** An amount for a chart's axis: "₹12.5L", "$1.2M". */
export function formatCompactMoney(cents: number, currency: Currency) {
  const value = Math.abs(cents) / 100
  const scale = SCALES[currency === 'INR' ? 'indian' : 'western'].find(([size]) => value >= size)
  const number = scale ? value / scale[0] : value
  const text = String(Number(number.toFixed(number >= 100 ? 0 : number >= 10 ? 1 : 2)))
  return `${cents < 0 ? '−' : ''}${SYMBOLS[currency]}${text}${scale?.[1] ?? ''}`
}
