import { exportCsv, type ExportRow } from '@settlr/shared/export'

/** Turns export rows into a CSV file and hands it to the browser to save. */
export function downloadCsv(rows: Array<ExportRow>, filename: string) {
  const csv = exportCsv(rows)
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
