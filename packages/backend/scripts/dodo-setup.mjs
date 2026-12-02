// Sets up Settlr Pro on a Dodo Payments account: the monthly and yearly
// products and the webhook endpoint, then prints the Convex env vars to set.
//
//   DODO_PAYMENTS_API_KEY=dodo_test_... node scripts/dodo-setup.mjs https://<deployment>.convex.site
//
// Uses test mode unless DODO_PAYMENTS_ENVIRONMENT=live_mode. Run it once per
// Dodo account and mode; it doesn't look for products it made before.

const key = process.env.DODO_PAYMENTS_API_KEY
const site = process.argv[2]?.replace(/\/$/, '')
if (!key || !site) {
  console.error('Usage: DODO_PAYMENTS_API_KEY=... node scripts/dodo-setup.mjs <CONVEX_SITE_URL>')
  process.exit(1)
}
const live = process.env.DODO_PAYMENTS_ENVIRONMENT === 'live_mode'
const base = live ? 'https://live.dodopayments.com' : 'https://test.dodopayments.com'

async function dodo(method, path, body) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  })
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`)
  return res.json()
}

const FEATURES =
  'the AI assistant and receipt scanning, recurring expenses, your own categories, group budgets and insights, email reminders, the email inbox, connecting Claude or ChatGPT, 30-day undo and every theme.'

async function product(name, interval, price) {
  const made = await dodo('POST', '/products', {
    name,
    description: `Settlr Pro, billed every ${interval.toLowerCase()} until you cancel: ${FEATURES}`,
    tax_category: 'saas',
    metadata: { app: 'settlr', plan: 'pro' },
    price: {
      type: 'recurring_price',
      price,
      currency: 'INR',
      tax_inclusive: true,
      discount: 0,
      purchasing_power_parity: false,
      payment_frequency_count: 1,
      payment_frequency_interval: interval,
      subscription_period_count: interval === 'Month' ? 10 : 20,
      subscription_period_interval: 'Year',
      trial_period_days: 0,
    },
  })
  return made.product_id
}

const monthly = await product('Settlr Pro – Monthly', 'Month', 9900)
const yearly = await product('Settlr Pro – Yearly', 'Year', 79900)
const webhook = await dodo('POST', '/webhooks', {
  url: `${site}/dodo/webhook`,
  description: 'Settlr Pro',
  filter_types: [
    'subscription.active',
    'subscription.updated',
    'subscription.renewed',
    'subscription.plan_changed',
    'subscription.past_due',
    'subscription.on_hold',
    'subscription.paused',
    'subscription.unpaused',
    'subscription.cancelled',
    'subscription.failed',
    'subscription.expired',
  ],
})
const { secret } = await dodo('GET', `/webhooks/${webhook.id}/secret`)

console.log(`Done. From packages/backend, set these on the matching deployment${live ? ' (--prod)' : ''}:

pnpm exec convex env set DODO_PAYMENTS_API_KEY=<the key>
pnpm exec convex env set DODO_PAYMENTS_ENVIRONMENT=${live ? 'live_mode' : 'test_mode'}
pnpm exec convex env set DODO_PAYMENTS_WEBHOOK_KEY=${secret}
pnpm exec convex env set DODO_PRODUCT_PRO_MONTHLY=${monthly}
pnpm exec convex env set DODO_PRODUCT_PRO_YEARLY=${yearly}`)
