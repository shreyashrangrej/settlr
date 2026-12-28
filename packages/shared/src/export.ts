import { toCsv } from './csv'

// The CSV export, the same file from the website and the Android app.

/** A row of `exports.range`. */
export type ExportRow = {
  date: string
  type: string
  description: string
  category: string
  where: string
  paidBy: string
  amountCents: number
  currency: string
  shareCents: number | null
  tags: string
  paymentMethod: string
}

export function exportCsv(rows: Array<ExportRow>) {
  const plain = (cents: number | null) => (cents === null ? '' : (cents / 100).toFixed(2))
  return toCsv([
    ['Date', 'Type', 'Description', 'Category', 'Where', 'Paid by', 'Amount', 'Currency', 'Your share', 'Tags', 'Paid with'],
    ...rows.map((r) => [
      r.date,
      r.type,
      r.description,
      r.category,
      r.where,
      r.paidBy,
      plain(r.amountCents),
      r.currency,
      plain(r.shareCents),
      r.tags,
      r.paymentMethod,
    ]),
  ])
}

/** "Goa trip!" → "goa-trip-.csv", a name any computer takes. */
export function exportFileName(name: string) {
  return `${name.replace(/[^\w-]+/g, '-').toLowerCase()}.csv`
}
