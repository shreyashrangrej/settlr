import { ConvexError, v } from 'convex/values'

import { internal } from './_generated/api'
import type { Id } from './_generated/dataModel'
import {
  env,
  httpAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type QueryCtx,
} from './_generated/server'
import { findGroup } from './groups'
import { requireUser } from './lib/auth'
import { MAX_RECEIPT_BYTES, RECEIPT_TYPES, deleteReceipt } from './lib/receipts'
import { sign, verify } from './lib/sign'
import { DAY, withinLimit } from './usage'

// Uploading a receipt takes three steps from the browser: get an upload URL,
// POST the file to it, then `create` a receipt from the returned storage id.
// The form keeps the receipt id and sends it with the expense.

// How long an uploaded receipt may stay unattached (the form was abandoned).
const UNATTACHED_TTL_MS = 24 * 60 * 60 * 1000

// Uploads a day per account. Generous for real use (each receipt, and each
// retry, is one), but it stops one account filling the storage.
export const UPLOADS_PER_DAY = 100

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    const { userId } = await requireUser(ctx)
    if (!(await withinLimit(ctx, `upload:${userId}`, UPLOADS_PER_DAY, DAY))) {
      throw new ConvexError(`You can upload up to ${UPLOADS_PER_DAY} files a day.`)
    }
    return await ctx.storage.generateUploadUrl()
  },
})

/**
 * Checks an uploaded file and records it as the caller's receipt. A file
 * that isn't an allowed type or size is deleted, and the reason returned
 * rather than thrown: throwing would roll back the delete too.
 */
export const create = mutation({
  args: { storageId: v.id('_storage'), fileName: v.string() },
  handler: async (
    ctx,
    args,
  ): Promise<{ receiptId: Id<'receipts'>; error: null } | { receiptId: null; error: string }> => {
    const { userId } = await requireUser(ctx)
    const file = await ctx.db.system.get('_storage', args.storageId)
    if (!file) throw new ConvexError('The upload didn’t finish. Try again.')
    const claimed = await ctx.db
      .query('receipts')
      .withIndex('by_storageId', (q) => q.eq('storageId', args.storageId))
      .unique()
    if (claimed) throw new ConvexError('That file is already attached.')

    const contentType = file.contentType ?? ''
    const error = !(RECEIPT_TYPES as ReadonlyArray<string>).includes(contentType)
      ? 'Receipts must be an image (JPEG, PNG, WebP or GIF) or a PDF.'
      : file.size > MAX_RECEIPT_BYTES
        ? 'Receipts can be up to 10 MB.'
        : null
    if (error) {
      await ctx.storage.delete(args.storageId)
      return { receiptId: null, error }
    }

    const receiptId = await ctx.db.insert('receipts', {
      userId,
      storageId: args.storageId,
      fileName: args.fileName.trim().slice(0, 120) || 'Receipt',
      contentType,
      size: file.size,
      attached: false,
    })
    await ctx.scheduler.runAfter(UNATTACHED_TTL_MS, internal.receipts.discardIfUnattached, {
      receiptId,
    })
    return { receiptId, error: null }
  },
})

/** Deletes a receipt that was uploaded but not attached (the form dropped it). */
export const discard = mutation({
  args: { receiptId: v.id('receipts') },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const receipt = await ctx.db.get('receipts', args.receiptId)
    if (receipt && receipt.userId === userId && !receipt.attached) {
      await deleteReceipt(ctx, receipt._id)
    }
    return null
  },
})

export const discardIfUnattached = internalMutation({
  args: { receiptId: v.id('receipts') },
  handler: async (ctx, args) => {
    const receipt = await ctx.db.get('receipts', args.receiptId)
    if (receipt && !receipt.attached) await deleteReceipt(ctx, receipt._id)
    return null
  },
})

const SWEEP_BATCH = 200

/**
 * Daily: deletes files uploaded a day or more ago that never became a
 * receipt (an upload URL was used but `create` never called), which the
 * scheduled cleanup in `create` can't know about. It looks back three days,
 * so a missed run is caught by the next.
 */
export const sweepOrphanUploads = internalMutation({
  args: { before: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const now = Date.now()
    const files = await ctx.db.system
      .query('_storage')
      .withIndex('by_creation_time', (q) =>
        q.gt('_creationTime', now - 3 * DAY).lt('_creationTime', args.before ?? now - DAY),
      )
      .order('desc')
      .take(SWEEP_BATCH)
    for (const file of files) {
      const receipt = await ctx.db
        .query('receipts')
        .withIndex('by_storageId', (q) => q.eq('storageId', file._id))
        .unique()
      if (!receipt) await ctx.storage.delete(file._id)
    }
    if (files.length === SWEEP_BATCH) {
      await ctx.scheduler.runAfter(0, internal.receipts.sweepOrphanUploads, {
        before: files[files.length - 1]._creationTime,
      })
    }
    return null
  },
})

// The expense `expenseId` from `source`, if the caller can see it.
async function findExpense(ctx: QueryCtx, userId: string, source: string, expenseId: string) {
  if (source === 'personal') {
    const id = ctx.db.normalizeId('personalExpenses', expenseId)
    const expense = id ? await ctx.db.get('personalExpenses', id) : null
    if (!expense || expense.userId !== userId) return null
    return { ...expense, source: 'personal' as const, backId: null }
  }
  if (source === 'friend') {
    const id = ctx.db.normalizeId('friendEntries', expenseId)
    const entry = id ? await ctx.db.get('friendEntries', id) : null
    if (!entry || entry.userId !== userId || entry.kind !== 'expense') return null
    return { ...entry, source: 'friend' as const, backId: entry.friendId as string }
  }
  if (source === 'group') {
    const id = ctx.db.normalizeId('groupExpenses', expenseId)
    const expense = id ? await ctx.db.get('groupExpenses', id) : null
    const group = expense ? await findGroup(ctx, userId, expense.groupId) : null
    if (!expense || !group) return null
    return {
      ...expense,
      currency: group.currency,
      source: 'group' as const,
      backId: group._id as string,
    }
  }
  return null
}

/**
 * An expense's receipt, for the receipt page: a URL to the file plus the
 * expense it belongs to. Null if the expense is missing, not the caller's
 * or has no receipt. Takes strings so bad URLs become a 404.
 */
export const forExpense = query({
  args: { source: v.string(), expenseId: v.string() },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const expense = await findExpense(ctx, userId, args.source, args.expenseId)
    const receipt = expense?.receiptId ? await ctx.db.get('receipts', expense.receiptId) : null
    if (!expense || !receipt) return null
    return {
      url: await receiptLink(userId, expense.source, args.expenseId),
      fileName: receipt.fileName,
      contentType: receipt.contentType,
      size: receipt.size,
      isPdf: receipt.contentType === 'application/pdf',
      expense: {
        source: expense.source,
        // Where "back" goes: the friend or group the expense is in.
        parentId: expense.backId,
        description: expense.description,
        amountCents: expense.amountCents,
        currency: expense.currency,
        category: expense.category,
        customCategory: expense.customCategory ?? null,
        date: expense.date,
      },
    }
  },
})

// Receipts are served through the /receipt route rather than storage URLs,
// which work for anyone who has one for as long as the file exists. A link
// is signed for one viewer and one expense, and the route checks again that
// the viewer can still see that expense, so leaving a group (or the expense
// being deleted) stops it working.

const RECEIPT_LINK = 'receipt'

async function receiptLink(userId: string, source: string, expenseId: string) {
  const params = new URLSearchParams({
    source,
    id: expenseId,
    u: userId,
    sig: await sign(RECEIPT_LINK, userId, source, expenseId),
  })
  return `${env.CONVEX_SITE_URL}/receipt?${params}`
}

/** The storage file behind an expense's receipt, if `userId` can see it. */
export const fileForLink = internalQuery({
  args: { userId: v.string(), source: v.string(), expenseId: v.string() },
  handler: async (ctx, args) => {
    const expense = await findExpense(ctx, args.userId, args.source, args.expenseId)
    const receipt = expense?.receiptId ? await ctx.db.get('receipts', expense.receiptId) : null
    if (!receipt) return null
    return {
      storageId: receipt.storageId,
      contentType: receipt.contentType,
      fileName: receipt.fileName,
    }
  },
})

export const serveHttp = httpAction(async (ctx, request) => {
  const params = new URL(request.url).searchParams
  const source = params.get('source') ?? ''
  const expenseId = params.get('id') ?? ''
  const userId = params.get('u') ?? ''
  const signature = params.get('sig') ?? ''
  if (!(await verify(signature, RECEIPT_LINK, userId, source, expenseId))) {
    return new Response('Not found', { status: 404 })
  }
  const file = await ctx.runQuery(internal.receipts.fileForLink, { userId, source, expenseId })
  if (!file) return new Response('Not found', { status: 404 })
  // Storage IDs are immutable per upload; validate ETag after authorization so
  // revoked viewers still receive 404 while repeat loads skip blob transfer.
  const etag = `"${file.storageId}"`
  const ifNoneMatch = request.headers.get('if-none-match')
  if (
    ifNoneMatch &&
    ifNoneMatch
      .split(',')
      .some((tag) => tag.trim().replace(/^W\//, '') === etag)
  ) {
    return new Response(null, {
      status: 304,
      headers: {
        ETag: etag,
        'Cache-Control': 'private, max-age=300',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
      },
    })
  }
  const blob = await ctx.storage.get(file.storageId)
  if (!blob) return new Response('Not found', { status: 404 })
  const name = file.fileName.replace(/[^\w .()-]/g, '_')
  return new Response(blob, {
    headers: {
      'Content-Type': file.contentType,
      'Content-Disposition': `inline; filename="${name}"`,
      ETag: etag,
      'Cache-Control': 'private, max-age=300',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    },
  })
})
