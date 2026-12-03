import type { Currency } from '@settlr/shared/schemas'

import { money } from './format'

// Family members (Settlr Pro): the people you pay for. Their expenses are
// personal expenses tagged with who they were for; nothing is split.

export type Totals = ReadonlyArray<{ currency: Currency; cents: number }>

/** "₹450.00 + $12.00", biggest first as the backend sends them; '' for none. */
export function totalsText(totals: Totals) {
  return totals.map((t) => money(t.cents, t.currency)).join(' + ')
}

/**
 * Who you spent most on in the month's main currency (the first total), or
 * null when nobody has anything in it.
 */
export function topMember<M extends { totals: Totals }>(members: ReadonlyArray<M>, totals: Totals) {
  const main = totals[0]
  if (!main) return null
  let best: { member: M; cents: number } | null = null
  for (const member of members) {
    const cents = member.totals.find((t) => t.currency === main.currency)?.cents ?? 0
    if (cents > 0 && (!best || cents > best.cents)) best = { member, cents }
  }
  return best && { ...best, currency: main.currency }
}
