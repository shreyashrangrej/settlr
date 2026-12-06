import { amountCents } from '@/lib/keypad'

// A bill for the table to claim, as typed on the phone: its items and
// whatever tax, tip or service adds. Kept free of React (bill.test.ts).

export type DraftItem = { name: string; amount: string }

/** The items as `bills.create` takes them, and what they come to with the extra. */
export function billArgs(items: Array<DraftItem>, extra: string) {
  const lines = items
    .filter((item) => item.name.trim() || item.amount)
    .map((item) => ({ name: item.name.trim(), amountCents: amountCents(item.amount) }))
  const itemsCents = lines.reduce((acc, line) => acc + line.amountCents, 0)
  const extraCents = amountCents(extra)
  return { items: lines, extraCents, totalCents: itemsCents + extraCents }
}

/** What's wrong with the bill, or null. */
export function billProblem(description: string, items: Array<DraftItem>, extra: string) {
  const { items: lines, extraCents } = billArgs(items, extra)
  if (!description.trim()) return 'Say what the bill was for.'
  if (lines.length === 0) return 'Add at least one item.'
  if (lines.some((line) => !line.name || line.amountCents <= 0)) return 'Give every item a name and a price.'
  const itemsCents = lines.reduce((acc, line) => acc + line.amountCents, 0)
  if (extraCents > itemsCents) return 'Tax and tip can’t be more than the items come to.'
  return null
}
