import { MAX_RECEIPT_BYTES, RECEIPT_TYPES } from '@settlr/shared/schemas'

// The rules for a receipt's file, free of the phone's pickers (lib/receipt.ts).

/** A form's receipt: one that's on the expense, or a new upload (`fresh`). */
export type Receipt = { id: string; name: string | null; fresh: boolean; image: boolean }

export type PickedFile = { uri: string; name: string; type: string; size?: number }

const MAX_PIXELS = 4_000_000
/** Photos over this are saved again as a smaller JPEG. */
export const BIG_BYTES = 1.5 * 1024 * 1024

export const allowed = (type: string) => (RECEIPT_TYPES as ReadonlyArray<string>).includes(type)

/** How to resize a photo to at most 4 megapixels, or null to leave its size alone. */
export function smallerSize(width: number, height: number) {
  if (width * height <= MAX_PIXELS) return null
  const scale = Math.sqrt(MAX_PIXELS / (width * height))
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}

/** What's wrong with a file as a receipt, or null. */
export function fileProblem(file: { type: string; size?: number }) {
  if (!allowed(file.type)) return 'Choose a photo or a PDF.'
  if (file.size !== undefined && file.size > MAX_RECEIPT_BYTES) return 'Receipts can be up to 10 MB.'
  return null
}

/** Something to tell the person as it is, not a bug (see `errorText`). */
export class Problem extends Error {}
