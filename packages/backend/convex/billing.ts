import DodoPayments from 'dodopayments'
import { ConvexError, v } from 'convex/values'

import { components, internal } from './_generated/api'
import {
  action,
  env,
  httpAction,
  internalMutation,
  internalQuery,
  query,
  type MutationCtx,
} from './_generated/server'
import { requireUser } from './lib/auth'
import {
  FREE_ASSISTANT_PER_MONTH,
  FREE_RESTORE_DAYS,
  FREE_SCANS_PER_MONTH,
  isPro,
  requirePro,
} from './lib/plan'
import { AI_PER_DAY, MONTH } from './usage'

// Settlr Pro, sold through Dodo Payments (the merchant of record: it
// charges, handles tax and sends receipts). `checkout` makes a Dodo
// checkout session and the browser goes there; Dodo then posts signed
// webhooks to /dodo/webhook, which is the only thing that turns Pro on or
// off. The `return_url` the customer comes back to proves nothing.
// `portal` opens Dodo's customer portal (cancel, card, invoices).

const interval = v.union(v.literal('month'), v.literal('year'))

// Statuses that give access. `past_due` is a renewal that failed inside
// the grace period, if one is set up in Dodo.
const ACTIVE = new Set(['active', 'past_due'])

function dodo() {
  const bearerToken = env.DODO_PAYMENTS_API_KEY
  if (!bearerToken) throw new ConvexError('Payments aren’t set up on this server yet.')
  return new DodoPayments({
    bearerToken,
    webhookKey: env.DODO_PAYMENTS_WEBHOOK_KEY ?? null,
    // Anything but an explicit live_mode stays in test mode.
    environment: env.DODO_PAYMENTS_ENVIRONMENT === 'live_mode' ? 'live_mode' : 'test_mode',
  })
}

function products() {
  const month = env.DODO_PRODUCT_PRO_MONTHLY
  const year = env.DODO_PRODUCT_PRO_YEARLY
  return month && year ? { month, year } : null
}

/** Which plan a product is, or null for products that aren't Settlr's. */
function intervalOf(productId: string) {
  const ids = products()
  if (!ids) return null
  if (productId === ids.month) return 'month' as const
  if (productId === ids.year) return 'year' as const
  return null
}

/**
 * Where checkout and the portal send people back to: the page's own origin
 * when it's the site or one of TRUSTED_ORIGINS (`*` matches within one
 * label run, as for Vercel previews), otherwise SITE_URL.
 */
export function returnOrigin(origin: string | undefined) {
  const site = env.SITE_URL.replace(/\/$/, '')
  if (!origin) return site
  let parsed: URL
  try {
    parsed = new URL(origin)
  } catch {
    return site
  }
  const asked = parsed.origin
  if (!/^https?:$/.test(parsed.protocol)) return site
  const allowed = [site, ...(env.TRUSTED_ORIGINS ?? '').split(',')]
    .map((o) => o.trim().replace(/\/$/, ''))
    .filter((o) => /^https?:\/\//.test(o))
  const matches = allowed.some((pattern) => {
    const re = new RegExp(
      `^${pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/.]*')}$`,
    )
    return re.test(asked)
  })
  return matches ? asked : site
}

/**
 * Whether the caller currently has Settlr Pro. Reads only `subscriptions`
 * (never `usage`), so AI chat/scan usage updates don't invalidate the app
 * shell or Pro badges.
 */
export const plan = query({
  args: {},
  handler: async (ctx) => {
    const { userId } = await requireUser(ctx)
    return { pro: await isPro(ctx, userId) }
  },
})

/** Your plan, your subscription and how much of the free AI you've used. */
export const status = query({
  args: {},
  handler: async (ctx) => {
    const { userId } = await requireUser(ctx)
    const used = async (kind: 'chat' | 'scan') => {
      const row = await ctx.db
        .query('usage')
        .withIndex('by_key', (q) => q.eq('key', `ai-free-${kind}:${userId}`))
        .unique()
      // The client works out whether the window is over (queries don't read
      // the clock).
      return row ? { count: row.count, resetsAt: row.windowStart + MONTH } : null
    }
    const [subscriptions, customer, assistant, scans] = await Promise.all([
      ctx.db
        .query('subscriptions')
        .withIndex('by_userId', (q) => q.eq('userId', userId))
        .take(20),
      ctx.db
        .query('billingCustomers')
        .withIndex('by_userId', (q) => q.eq('userId', userId))
        .unique(),
      used('chat'),
      used('scan'),
    ])
    // The one giving access, else the latest.
    const current =
      subscriptions.find((s) => s.access) ??
      subscriptions.sort((a, b) => b.eventAt - a.eventAt)[0] ??
      null
    return {
      pro: subscriptions.some((s) => s.access),
      available: Boolean(env.DODO_PAYMENTS_API_KEY && products()),
      subscription: current && {
        interval: current.interval,
        status: current.status,
        access: current.access,
        cancelAtPeriodEnd: current.cancelAtPeriodEnd,
        periodEnd: current.periodEnd,
        // Granted by hand (`billing.grant`), so there's nothing to manage.
        complimentary: current.status === 'complimentary',
      },
      canManage: Boolean(customer),
      limits: {
        assistantPerMonth: FREE_ASSISTANT_PER_MONTH,
        scansPerMonth: FREE_SCANS_PER_MONTH,
        aiPerDay: AI_PER_DAY,
        freeRestoreDays: FREE_RESTORE_DAYS,
      },
      usage: { assistant, scans },
    }
  },
})

/** Throws unless the caller has Pro, for actions (mcp.ts). */
export const requireProQuery = internalQuery({
  args: { feature: v.string() },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    await requirePro(ctx, userId, args.feature)
    return null
  },
})

/** What checkout and the portal need to know about the caller. */
export const account = internalQuery({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx)
    const customer = await ctx.db
      .query('billingCustomers')
      .withIndex('by_userId', (q) => q.eq('userId', me.userId))
      .unique()
    return { ...me, pro: await isPro(ctx, me.userId), customerId: customer?.customerId ?? null }
  },
})

export const saveCustomer = internalMutation({
  args: { customerId: v.string() },
  handler: async (ctx, args) => {
    const { userId } = await requireUser(ctx)
    const existing = await ctx.db
      .query('billingCustomers')
      .withIndex('by_userId', (q) => q.eq('userId', userId))
      .unique()
    if (existing) return existing.customerId
    await ctx.db.insert('billingCustomers', { userId, customerId: args.customerId })
    return args.customerId
  },
})

/**
 * Starts a checkout for Pro, billed monthly or yearly, and returns the
 * Dodo page to send the browser to. `origin` is the page's own origin, so
 * a preview deployment comes back to itself.
 */
export const checkout = action({
  args: { interval, origin: v.optional(v.string()) },
  handler: async (ctx, args): Promise<string> => {
    const me: {
      userId: string
      name: string
      email: string
      pro: boolean
      customerId: string | null
    } = await ctx.runQuery(internal.billing.account, {})
    if (me.pro) throw new ConvexError('You already have Settlr Pro.')
    const ids = products()
    if (!ids) throw new ConvexError('Payments aren’t set up on this server yet.')
    if (!me.email) throw new ConvexError('Your account needs an email address to subscribe.')
    const client = dodo()
    // A customer of our own first, so every webhook about them can be
    // matched to this account by its customer id.
    let customerId = me.customerId
    if (!customerId) {
      const customer = await client.customers.create({
        email: me.email,
        name: me.name,
        metadata: { settlr_user: me.userId },
      })
      customerId = await ctx.runMutation(internal.billing.saveCustomer, {
        customerId: customer.customer_id,
      })
    }
    const session = await client.checkoutSessions.create({
      product_cart: [{ product_id: ids[args.interval], quantity: 1 }],
      customer: { customer_id: customerId! },
      metadata: { settlr_user: me.userId },
      return_url: `${returnOrigin(args.origin)}/pro?checkout=done`,
    })
    if (!session.checkout_url) throw new ConvexError('Checkout isn’t available right now.')
    return session.checkout_url
  },
})

/** A link to Dodo's customer portal: cancel, change card, invoices. */
export const portal = action({
  args: { origin: v.optional(v.string()) },
  handler: async (ctx, args): Promise<string> => {
    const me: { customerId: string | null } = await ctx.runQuery(internal.billing.account, {})
    if (!me.customerId) throw new ConvexError('You don’t have a subscription to manage.')
    const session = await dodo().customers.customerPortal.create(me.customerId, {
      return_url: `${returnOrigin(args.origin)}/pro`,
    })
    return session.link
  },
})

// What the webhook route passes on from a verified subscription webhook.
const subscriptionEvent = {
  webhookId: v.string(),
  eventAt: v.number(),
  subscriptionId: v.string(),
  customerId: v.string(),
  productId: v.string(),
  status: v.string(),
  cancelAtPeriodEnd: v.boolean(),
  periodEnd: v.number(),
  // `metadata.settlr_user` from our checkout session, when Dodo carries it.
  userId: v.optional(v.string()),
}

async function upsertSubscription(
  ctx: MutationCtx,
  row: {
    userId: string
    subscriptionId: string
    customerId: string
    productId: string
    interval: 'month' | 'year'
    status: string
    cancelAtPeriodEnd: boolean
    periodEnd: number
    eventAt: number
  },
) {
  const now = Date.now()
  const access =
    ACTIVE.has(row.status) ||
    row.status === 'complimentary' ||
    // Cancelled at the end of a paid period: Pro until then.
    (row.status === 'cancelled' && row.periodEnd > now)
  const existing = await ctx.db
    .query('subscriptions')
    .withIndex('by_subscriptionId', (q) => q.eq('subscriptionId', row.subscriptionId))
    .unique()
  if (existing && existing.eventAt > row.eventAt) return 'stale' as const
  if (existing) await ctx.db.replace('subscriptions', existing._id, { ...row, access })
  else await ctx.db.insert('subscriptions', { ...row, access })
  if (access && row.status === 'cancelled') {
    await ctx.scheduler.runAt(row.periodEnd, internal.billing.expire, {
      subscriptionId: row.subscriptionId,
    })
  }
  return access ? ('pro' as const) : ('free' as const)
}

/**
 * Applies one verified subscription webhook. Ignores repeats, older events
 * than the one stored, other products on the same Dodo account and
 * customers it can't tie to an account.
 */
export const applySubscription = internalMutation({
  args: subscriptionEvent,
  handler: async (ctx, args) => {
    const seen = await ctx.db
      .query('webhookEvents')
      .withIndex('by_webhookId', (q) => q.eq('webhookId', args.webhookId))
      .unique()
    if (seen) return 'duplicate'
    await ctx.db.insert('webhookEvents', { webhookId: args.webhookId })
    const plan = intervalOf(args.productId)
    if (!plan) return 'ignored'
    // The customer we made at checkout is the reliable link; the metadata
    // is only a fallback, and must agree with an existing subscription.
    const customer = await ctx.db
      .query('billingCustomers')
      .withIndex('by_customerId', (q) => q.eq('customerId', args.customerId))
      .unique()
    const existing = await ctx.db
      .query('subscriptions')
      .withIndex('by_subscriptionId', (q) => q.eq('subscriptionId', args.subscriptionId))
      .unique()
    const userId = customer?.userId ?? existing?.userId ?? args.userId
    if (!userId) {
      console.warn('Dodo subscription for an unknown customer', args.subscriptionId)
      return 'ignored'
    }
    return await upsertSubscription(ctx, {
      userId,
      subscriptionId: args.subscriptionId,
      customerId: args.customerId,
      productId: args.productId,
      interval: plan,
      status: args.status,
      cancelAtPeriodEnd: args.cancelAtPeriodEnd,
      periodEnd: args.periodEnd,
      eventAt: args.eventAt,
    })
  },
})

/** Ends a cancelled subscription's access once its paid period is over. */
export const expire = internalMutation({
  args: { subscriptionId: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query('subscriptions')
      .withIndex('by_subscriptionId', (q) => q.eq('subscriptionId', args.subscriptionId))
      .unique()
    if (row && row.access && row.status === 'cancelled' && row.periodEnd <= Date.now()) {
      await ctx.db.patch('subscriptions', row._id, { access: false })
    }
    return null
  },
})

/**
 * Gives (or with `on: false`, takes back) Pro without a payment: for the
 * team, testers and the browser tests. By account email, or by `userId`
 * (the identity's tokenIdentifier). From the CLI:
 * `convex run billing:grant '{"email":"a@b.c","on":true}'`.
 */
export const grant = internalMutation({
  args: { email: v.optional(v.string()), userId: v.optional(v.string()), on: v.boolean() },
  handler: async (ctx, args) => {
    let userId = args.userId
    if (!userId && args.email) {
      const email = args.email.trim().toLowerCase()
      const user = await ctx.runQuery(components.betterAuth.adapter.findOne, {
        model: 'user',
        where: [{ field: 'email', value: email }],
      })
      if (!user) throw new ConvexError(`No Settlr account has the email ${email}.`)
      // How Convex builds tokenIdentifier from Better Auth's JWT.
      userId = `${env.CONVEX_SITE_URL}|${user._id}`
    }
    if (!userId) throw new ConvexError('Pass an email or a userId.')
    const profile = { userId }
    const subscriptionId = `complimentary:${profile.userId}`
    const existing = await ctx.db
      .query('subscriptions')
      .withIndex('by_subscriptionId', (q) => q.eq('subscriptionId', subscriptionId))
      .unique()
    if (!args.on) {
      if (existing) await ctx.db.delete('subscriptions', existing._id)
      return null
    }
    const row = {
      userId: profile.userId,
      subscriptionId,
      customerId: '',
      productId: '',
      interval: 'year' as const,
      status: 'complimentary',
      cancelAtPeriodEnd: false,
      periodEnd: 0,
      access: true,
      eventAt: Date.now(),
    }
    if (existing) await ctx.db.replace('subscriptions', existing._id, row)
    else await ctx.db.insert('subscriptions', row)
    return null
  },
})

const time = (value: string | null | undefined) => {
  const ms = value ? Date.parse(value) : NaN
  return Number.isFinite(ms) ? ms : 0
}

/** Dodo's webhooks (Standard Webhooks signatures, checked on the raw body). */
export const webhookHttp = httpAction(async (ctx, request) => {
  if (!env.DODO_PAYMENTS_API_KEY || !env.DODO_PAYMENTS_WEBHOOK_KEY) {
    return new Response('Payments are off', { status: 404 })
  }
  const raw = await request.text()
  const headers = {
    'webhook-id': request.headers.get('webhook-id') ?? '',
    'webhook-signature': request.headers.get('webhook-signature') ?? '',
    'webhook-timestamp': request.headers.get('webhook-timestamp') ?? '',
  }
  let event: DodoPayments.UnwrapWebhookEvent
  try {
    event = dodo().webhooks.unwrap(raw, { headers })
  } catch {
    return new Response('Invalid signature', { status: 401 })
  }
  if (event.type.startsWith('subscription.') && 'subscription_id' in event.data) {
    const data = event.data as DodoPayments.Subscription
    const settlrUser = data.metadata?.settlr_user
    await ctx.runMutation(internal.billing.applySubscription, {
      webhookId: headers['webhook-id'],
      eventAt: time(event.timestamp as unknown as string) || Number(headers['webhook-timestamp']) * 1000,
      subscriptionId: data.subscription_id,
      customerId: data.customer.customer_id,
      productId: data.product_id,
      status: data.status,
      cancelAtPeriodEnd: Boolean(data.cancel_at_next_billing_date),
      periodEnd: time(data.next_billing_date),
      userId: typeof settlrUser === 'string' && settlrUser ? settlrUser : undefined,
    })
  }
  return Response.json({ received: true })
})
