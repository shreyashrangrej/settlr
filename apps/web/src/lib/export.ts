import { toCsv } from '@settlr/shared/csv'
import type { FunctionReturnType } from 'convex/server'

import type { api } from '@settlr/backend/convex/_generated/api'

type ExportRows = FunctionReturnType<typeof api.exports.range>['rows']

/** Turns export rows into a CSV file and hands it to the browser to save. */
export function downloadCsv(rows: ExportRows, filename: string) {
  const plain = (cents: number | null) => (cents === null ? '' : (cents / 100).toFixed(2))
  const csv = toCsv([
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
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
