import type { Currency } from './schemas'

// Formatting used by server-rendered routes. The locale and time zone are
// fixed so server HTML and client hydration always produce identical text.

const moneyFormatters = new Map<string, Intl.NumberFormat>()

/** Rupees group digits the Indian way (₹1,00,000); negatives use a real minus. */
export function formatMoney(cents: number, currency: Currency) {
  let formatter = moneyFormatters.get(currency)
  if (!formatter) {
    formatter = new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
      style: 'currency',
      currency,
    })
    moneyFormatters.set(currency, formatter)
  }
  return formatter.format(cents / 100).replace('-', '−')
}

const wholeFormatters = new Map<string, Intl.NumberFormat>()

/** An amount rounded to whole units, for tight spaces: "₹58,400", "$130". */
export function formatWholeMoney(cents: number, currency: Currency) {
  let formatter = wholeFormatters.get(currency)
  if (!formatter) {
    formatter = new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
      minimumFractionDigits: 0,
    })
    wholeFormatters.set(currency, formatter)
  }
  return formatter.format(Math.round(cents / 100)).replace('-', '−')
}

/** Every non-zero currency in a balance, e.g. "$12.00 + €4.50". */
export function formatBalances(
  balances: Partial<Record<string, number>>,
  { absolute = false } = {},
) {
  return Object.entries(balances)
    .filter(([, cents]) => cents)
    .map(([currency, cents]) =>
      formatMoney(absolute ? Math.abs(cents ?? 0) : (cents ?? 0), currency as Currency),
    )
    .join(' + ')
}

const dateFormatter = new Intl.DateTimeFormat('en-US', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})

/** Formats a `YYYY-MM-DD` date string. */
export function formatDate(isoDate: string) {
  return dateFormatter.format(new Date(`${isoDate}T00:00:00Z`))
}

const longDateFormatter = new Intl.DateTimeFormat('en-US', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
})

/** A `YYYY-MM-DD` date as "Tuesday, 13 October". */
export function formatLongDate(isoDate: string) {
  const parts = longDateFormatter.formatToParts(new Date(`${isoDate}T00:00:00Z`))
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
  return `${part('weekday')}, ${part('day')} ${part('month')}`
}

const monthFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})

/** Formats a `YYYY-MM` month string, e.g. "September 2026". */
export function formatMonth(month: string) {
  return monthFormatter.format(new Date(`${month}-01T00:00:00Z`))
}

/** The `YYYY-MM` month `delta` months after `month`. */
export function shiftMonth(month: string, delta: number) {
  const [year, m] = month.split('-').map(Number)
  const date = new Date(Date.UTC(year, m - 1 + delta, 1))
  return date.toISOString().slice(0, 7)
}

/**
 * The current month in UTC. Call it in server components (and pass it down),
 * not while rendering client ones.
 */
export function currentMonth() {
  return new Date().toISOString().slice(0, 7)
}

/** "1 expense", "3 expenses". */
export function plural(count: number, word: string, many = `${word}s`) {
  return `${count} ${count === 1 ? word : many}`
}

export function categoryLabel(category: string) {
  return category.charAt(0).toUpperCase() + category.slice(1)
}

export function memberName(members: Array<{ id: string; name: string }>, id: string) {
  return members.find((m) => m.id === id)?.name ?? 'Former member'
}

/** Parses user input like "12.5" or "1,234.56" into integer cents. */
export function parseAmountToCents(input: string): number | null {
  const normalized = input.replace(/[,\s]/g, '')
  if (!/^\d+(\.\d{0,2})?$/.test(normalized)) return null
  const [whole, fraction = ''] = normalized.split('.')
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
}

/** Whether typed amount text is a sum, like "56+28", rather than a number. */
export function isAmountExpression(input: string): boolean {
  return /\d\.?[-−+*/×÷xX]/.test(input.replace(/[,\s]/g, '')) || /[()]/.test(input)
}

/**
 * Parses typed amount text into integer cents, working out a sum first:
 * "56+28" is 8400, "1,200/3" is 40000, "(450+90)*2" is 108000. Takes
 * + - * / (and × ÷ x), brackets and decimals; anything else, a division by
 * zero, or a total that isn't more than zero is null. A plain number is
 * read as `parseAmountToCents` reads it. The total is rounded to cents.
 */
export function evaluateAmountToCents(input: string): number | null {
  if (!isAmountExpression(input)) return parseAmountToCents(input)
  const text = input
    .replace(/[,\s]/g, '')
    .replace(/[×xX]/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
  if (text.length > 100) return null
  let i = 0
  // expression := term (('+' | '-') term)*
  // term       := factor (('*' | '/') factor)*
  // factor     := '-' factor | number | '(' expression ')'
  const expression = (): number => {
    let value = term()
    while (text[i] === '+' || text[i] === '-') {
      const op = text[i++]
      const next = term()
      value = op === '+' ? value + next : value - next
    }
    return value
  }
  const term = (): number => {
    let value = factor()
    while (text[i] === '*' || text[i] === '/') {
      const op = text[i++]
      const next = factor()
      value = op === '*' ? value * next : value / next
    }
    return value
  }
  const factor = (): number => {
    if (text[i] === '-') {
      i++
      return -factor()
    }
    if (text[i] === '(') {
      i++
      const value = expression()
      if (text[i++] !== ')') return Number.NaN
      return value
    }
    const match = /^(\d+(\.\d*)?|\.\d+)/.exec(text.slice(i))
    if (!match) return Number.NaN
    i += match[0].length
    return Number(match[0])
  }
  const value = expression()
  if (i !== text.length || !Number.isFinite(value) || value <= 0) return null
  // Past this, cents aren't exact (and toFixed turns to "1e+21"); the form
  // checks the real maximum.
  if (value * 100 > Number.MAX_SAFE_INTEGER) return null
  // toFixed first, so 1.005 (100.4999… cents in floating point) rounds up.
  const cents = Math.round(Number((value * 100).toFixed(6)))
  return cents > 0 && Number.isSafeInteger(cents) ? cents : null
}

export function todayIsoDate() {
  return new Date().toISOString().slice(0, 10)
}
