'use client'

import { useRef, useState } from 'react'
import { useConvexAction, useConvexMutation } from '@convex-dev/react-query'
import Link from 'next/link'
import { FileText, Paperclip, ReceiptText, ScanText, X } from 'lucide-react'
import { toast } from 'sonner'
import type { FunctionReturnType } from 'convex/server'

import { Button, buttonVariants } from '#/components/ui/button'
import { FieldError } from '#/components/ui/field'
import { Spinner } from '#/components/ui/spinner'
import { errorMessage } from '#/lib/errors'
import { MAX_RECEIPT_BYTES, RECEIPT_TYPES } from '@settlr/shared/schemas'
import { cn } from '#/lib/utils'
import { api } from '@settlr/backend/convex/_generated/api'
import type { Id } from '@settlr/backend/convex/_generated/dataModel'
import { ProAwareError } from '#/components/pro'

// Receipts: an image or PDF attached to an expense, kept in Convex file
// storage. Forms upload the file as soon as it's picked and send the
// receipt's id with the expense (see convex/receipts.ts).

export type ReceiptSource = 'personal' | 'friend' | 'group'

/**
 * A form's receipt: the one already on the expense (no name known), or a
 * new upload (`fresh`, not attached to anything until the form is saved).
 */
export type ReceiptValue = {
  id: Id<'receipts'>
  name: string | null
  fresh: boolean
  // A photo (only those can be scanned).
  image?: boolean
} | null

/** What scanning a receipt found, for a form to fill in. */
export type ScannedReceipt = FunctionReturnType<typeof api.scan.receipt>

/** The receipt already on an expense, as a form's starting value. */
export function existingReceipt(id: Id<'receipts'> | null | undefined): ReceiptValue {
  return id ? { id, name: null, fresh: false } : null
}

// Large phone camera photos (>1.5 MB JPEG/PNG/WebP) are resized client-side
// by total pixel budget (4 MP, preserving tall receipt aspect ratios for OCR)
// before upload; animated GIFs, PDFs and smaller files are uploaded untouched.
const COMPRESS_THRESHOLD_BYTES = 1.5 * 1024 * 1024
const MAX_RAW_INPUT_BYTES = 50 * 1024 * 1024
const MAX_RECEIPT_PIXELS = 4_000_000
const MAX_CANVAS_EDGE = 8192
const COMPRESSIBLE_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])

async function maybeCompressReceipt(file: File): Promise<File> {
  if (
    !COMPRESSIBLE_IMAGE_TYPES.has(file.type) ||
    file.size <= COMPRESS_THRESHOLD_BYTES ||
    file.size > MAX_RAW_INPUT_BYTES ||
    typeof createImageBitmap !== 'function'
  ) {
    return file
  }
  let bitmap: ImageBitmap | null = null
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const pixels = bitmap.width * bitmap.height
    const pixelScale = pixels > MAX_RECEIPT_PIXELS ? Math.sqrt(MAX_RECEIPT_PIXELS / pixels) : 1
    const longest = Math.max(bitmap.width, bitmap.height)
    const edgeScale = longest > MAX_CANVAS_EDGE ? MAX_CANVAS_EDGE / longest : 1
    const scale = Math.min(1, pixelScale, edgeScale)
    const width = Math.max(1, Math.round(bitmap.width * scale))
    const height = Math.max(1, Math.round(bitmap.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) return file
    const outputType = file.type === 'image/webp' ? 'image/webp' : 'image/jpeg'
    // Transparent PNGs converted to JPEG would turn transparent regions black
    // unless painted onto white first.
    if (outputType === 'image/jpeg') {
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, width, height)
    }
    ctx.drawImage(bitmap, 0, 0, width, height)
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, outputType, 0.85),
    )
    if (!blob || blob.size >= file.size) return file
    const ext = outputType === 'image/webp' ? '.webp' : '.jpg'
    const baseName = file.name.replace(/\.[^.]+$/, '') || 'receipt'
    return new File([blob], `${baseName}${ext}`, { type: outputType })
  } catch {
    return file
  } finally {
    bitmap?.close()
  }
}

/** Picks, uploads, replaces or removes an expense's receipt. */
export function ReceiptField({
  id,
  value,
  onChange,
  onScan,
}: {
  id: string
  value: ReceiptValue
  onChange: (value: ReceiptValue) => void
  /** Offers "Fill from receipt" for a new photo, and hands over what it read. */
  onScan?: (scanned: ScannedReceipt) => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState(false)
  const [scanning, setScanning] = useState(false)
  const scan = useConvexAction(api.scan.receipt)

  async function runScan(receiptId: Id<'receipts'>) {
    if (!onScan) return
    setScanning(true)
    setError(null)
    try {
      const scanned = await scan({ receiptId })
      onScan(scanned)
      toast.success('Filled in from the receipt. Check it before saving.')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setScanning(false)
    }
  }
  const [error, setError] = useState<string | null>(null)
  const generateUploadUrl = useConvexMutation(api.receipts.generateUploadUrl)
  const createReceipt = useConvexMutation(api.receipts.create)
  const discard = useConvexMutation(api.receipts.discard)

  // A fresh upload isn't attached to anything, so drop it right away.
  function release(current: ReceiptValue) {
    if (current?.fresh) void discard({ receiptId: current.id }).catch(() => {})
  }

  async function upload(file: File) {
    setError(null)
    if (!(RECEIPT_TYPES as ReadonlyArray<string>).includes(file.type)) {
      setError('Choose an image (JPEG, PNG, WebP or GIF) or a PDF.')
      return
    }
    setPending(true)
    try {
      // Compress large camera photos before checking the 10 MB upload cap so
      // high-res mobile photos still succeed.
      const prepared = await maybeCompressReceipt(file)
      if (prepared.size > MAX_RECEIPT_BYTES) {
        setError('Receipts can be up to 10 MB.')
        return
      }
      const url = await generateUploadUrl({})
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': prepared.type },
        body: prepared,
      })
      if (!response.ok) throw new Error('The upload failed. Try again.')
      const { storageId } = (await response.json()) as { storageId: Id<'_storage'> }
      const created = await createReceipt({ storageId, fileName: prepared.name })
      if (created.error !== null) {
        setError(created.error)
        return
      }
      const { receiptId } = created
      release(value)
      onChange({
        id: receiptId,
        name: prepared.name,
        fresh: true,
        image: prepared.type.startsWith('image/'),
      })
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="grid gap-2">
      <input
        ref={inputRef}
        id={id}
        type="file"
        accept={RECEIPT_TYPES.join(',')}
        className="sr-only"
        tabIndex={-1}
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) void upload(file)
        }}
      />
      {value ? (
        <div className="flex min-h-9 items-center gap-2 rounded-lg border bg-field px-3 py-1 text-sm sm:min-h-8">
          <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate">{value.name ?? 'Receipt attached'}</span>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={pending}
            onClick={() => inputRef.current?.click()}
          >
            {pending && <Spinner />}
            Replace
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Remove receipt"
            disabled={pending}
            onClick={() => {
              release(value)
              onChange(null)
            }}
          >
            <X />
          </Button>
        </div>
      ) : (
        <button
          type="button"
          className="flex min-h-16 items-center gap-3.5 rounded-lg border-[1.5px] border-dashed border-input px-4 py-2.5 text-left outline-none hover:bg-tile/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:opacity-60"
          disabled={pending}
          onClick={() => inputRef.current?.click()}
        >
          <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-tile text-primary [&_svg]:size-5">
            {pending ? <Spinner /> : <ReceiptText />}
          </span>
          <span className="grid gap-0.5">
            <span className="font-medium">
              {pending ? 'Uploading…' : 'Attach a receipt'}
            </span>
            <span className="text-xs text-muted-foreground">A photo or PDF, up to 10 MB.</span>
          </span>
        </button>
      )}
      {onScan && value?.fresh && value.image && (
        <Button
          type="button"
          variant="outline"
          className="justify-self-start"
          disabled={scanning || pending}
          onClick={() => void runScan(value.id)}
        >
          {scanning ? <Spinner /> : <ScanText />}
          {scanning ? 'Reading the receipt…' : 'Fill from receipt'}
        </Button>
      )}
      {error && (
        <FieldError>
          <ProAwareError message={error} />
        </FieldError>
      )}
    </div>
  )
}

/** A paperclip that opens an expense's receipt in the receipt viewer. */
export function ReceiptLink({
  source,
  expenseId,
  className,
}: {
  source: ReceiptSource
  expenseId: string
  className?: string
}) {
  return (
    <Link
      href={`/receipts/${source}/${expenseId}`}
      aria-label="View receipt"
      title="View receipt"
      className={cn(
        buttonVariants({ variant: 'ghost', size: 'icon-xs' }),
        'shrink-0 text-muted-foreground hover:text-foreground',
        className,
      )}
    >
      <Paperclip />
    </Link>
  )
}
