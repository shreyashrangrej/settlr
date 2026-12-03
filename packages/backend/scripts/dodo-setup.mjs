// Sets up Settlr Pro on a Dodo Payments account: the Settlr brand (its name
// and logo on checkout and invoices), the monthly and yearly products under
// it and the webhook endpoint, then prints the Convex env vars to set.
//
//   DODO_PAYMENTS_API_KEY=dodo_test_... node scripts/dodo-setup.mjs https://<deployment>.convex.site
//
// Uses test mode unless DODO_PAYMENTS_ENVIRONMENT=live_mode. Run it once per
// Dodo account and mode; it reuses the brand but not products it made before.

import { readFileSync } from 'node:fs'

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

// Settlr is a brand of the business that owns the key: same KYC and
// payouts, but its own name, logo and statement descriptor.
async function brand() {
  const { items } = await dodo('GET', '/brands')
  const found = items.find((b) => b.name === 'Settlr')
  if (found) return found.brand_id
  const made = await dodo('POST', '/brands', {
    name: 'Settlr',
    description:
      'Settlr is an expense-splitting app: track shared expenses with friends and groups and settle up. Settlr Pro adds AI, automation and extras.',
    support_email: 'settlr@entapex.com',
    url: 'https://settlr.entapex.com',
    statement_descriptor: 'SETTLR',
  })
  const image = await dodo('PUT', `/brands/${made.brand_id}/images`)
  const logo = readFileSync(new URL('./settlr-logo.png', import.meta.url))
  const put = await fetch(image.url, { method: 'PUT', headers: { 'Content-Type': 'image/png' }, body: logo })
  if (!put.ok) throw new Error(`Logo upload: ${put.status}`)
  await dodo('PATCH', `/brands/${made.brand_id}`, { image_id: image.image_id })
  return made.brand_id
}

const FEATURES =
  'the AI assistant and receipt scanning, family members, recurring expenses, your own categories, group budgets and insights, email reminders, the email inbox, connecting Claude or ChatGPT, 30-day undo and every theme.'

async function product(name, interval, price) {
  const made = await dodo('POST', '/products', {
    name,
    brand_id: brandId,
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

const brandId = await brand()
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
