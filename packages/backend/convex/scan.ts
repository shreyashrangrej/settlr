import { ConvexError, v } from 'convex/values'

import { internal } from './_generated/api'
import { action, internalQuery } from './_generated/server'
import { requireUser } from './lib/auth'
import { extractExpense, type Extracted } from './lib/extract'

// "Fill from receipt": reads an uploaded receipt photo with a vision model
// and returns what it found for the form to fill in. Nothing is saved.

// The photo goes to the model inline, so no working link to it is left
// with OpenRouter or the model's provider. Model providers cap inline
// images at about 5 MB; larger photos go as a storage link instead.
const MAX_INLINE_BYTES = 5 * 1024 * 1024

export const receiptFile = internalQuery({
  args: { receiptId: v.id('receipts') },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const receipt = await ctx.db.get('receipts', args.receiptId)
    if (!receipt || receipt.userId !== userId) return null
    return {
      storageId: receipt.storageId,
      contentType: receipt.contentType,
      size: receipt.size,
    }
  },
})

function dataUrl(contentType: string, bytes: ArrayBuffer) {
  const view = new Uint8Array(bytes)
  let binary = ''
  for (let i = 0; i < view.length; i += 0x8000) {
    binary += String.fromCharCode(...view.subarray(i, i + 0x8000))
  }
  return `data:${contentType};base64,${btoa(binary)}`
}

export const receipt = action({
  args: { receiptId: v.id('receipts') },
  handler: async (ctx, args): Promise<Extracted> => {
    const found = await ctx.runQuery(internal.scan.receiptFile, args)
    if (!found) throw new ConvexError('That receipt is no longer available.')
    if (!found.contentType.startsWith('image/')) {
      throw new ConvexError('Only photos can be read. Fill a PDF in by hand.')
    }
    const url =
      found.size <= MAX_INLINE_BYTES
        ? await ctx.storage
            .get(found.storageId)
            .then((blob) => (blob ? blob.arrayBuffer() : null))
            .then((bytes) => (bytes ? dataUrl(found.contentType, bytes) : null))
        : await ctx.storage.getUrl(found.storageId)
    if (!url) throw new ConvexError('That receipt is no longer available.')
    await ctx.runMutation(internal.usage.ai, { kind: 'scan' })
    return await extractExpense(
      [
        { type: 'text', text: 'Here is the receipt.' },
        { type: 'image_url', image_url: { url } },
      ],
      { vision: true },
    )
  },
})
