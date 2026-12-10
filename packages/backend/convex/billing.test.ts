import { Webhook } from 'standardwebhooks'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { api, internal } from './_generated/api'
import { returnOrigin } from './billing'
import { FREE_ASSISTANT_PER_MONTH, FREE_SCANS_PER_MONTH } from './lib/plan'
import { as, givePro, setup, today, type Backend } from './test.setup'
import { DAY } from './usage'

// Settlr Pro: signed Dodo webhooks turn it on and off, and the features it
// covers are refused without it (while everything you need to split stays
// free, with no cap on expenses).

const SECRET = `whsec_${btoa('settlr-test-webhook-secret-32bytes!')}`
const MONTHLY = 'pdt_monthly'
const YEARLY = 'pdt_yearly'

beforeEach(() => {
  vi.stubEnv('DODO_PAYMENTS_API_KEY', 'dodo_test_key')
  vi.stubEnv('DODO_PAYMENTS_WEBHOOK_KEY', SECRET)
  vi.stubEnv('DODO_PRODUCT_PRO_MONTHLY', MONTHLY)
  vi.stubEnv('DODO_PRODUCT_PRO_YEARLY', YEARLY)
  vi.stubEnv('SITE_URL', 'https://settlr.example.com')
  vi.stubEnv('TRUSTED_ORIGINS', 'exp://,https://settlr-*-team.vercel.app')
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

let sent = 0
const DAYS = (n: number) => new Date(Date.now() + n * DAY).toISOString()

/** A subscription webhook, signed as Dodo signs them. */
function signed(
  type: string,
  data: Partial<{
    subscription_id: string
    customer_id: string
    product_id: string
    status: string
    cancel_at_next_billing_date: boolean
    next_billing_date: string
    metadata: Record<string, string>
  }> = {},
  options: { at?: Date; id?: string; secret?: string } = {},
) {
  const at = options.at ?? new Date()
  const id = options.id ?? `msg_${++sent}`
  const body = JSON.stringify({
    business_id: 'bus_1',
    type,
    timestamp: at.toISOString(),
    data: {
      payload_type: 'Subscription',
      subscription_id: data.subscription_id ?? 'sub_1',
      customer: { customer_id: data.customer_id ?? 'cus_alice', email: 'alice@example.com', name: 'Alice' },
      product_id: data.product_id ?? MONTHLY,
      status: data.status ?? 'active',
      cancel_at_next_billing_date: data.cancel_at_next_billing_date ?? false,
      next_billing_date: data.next_billing_date ?? DAYS(30),
      metadata: data.metadata ?? {},
    },
  })
  const signature = new Webhook(options.secret ?? SECRET).sign(id, at, body)
  return {
    method: 'POST',
    body,
    headers: {
      'content-type': 'application/json',
      'webhook-id': id,
      'webhook-timestamp': String(Math.floor(at.getTime() / 1000)),
      'webhook-signature': signature,
    },
  }
}

/** Alice, with the Dodo customer that checkout makes for her. */
async function withCustomer(t: Backend) {
  await t.run((ctx) =>
    ctx.db.insert('billingCustomers', { userId: 'test|alice', customerId: 'cus_alice' }),
  )
  return as(t, 'Alice')
}

const plan = async (user: ReturnType<typeof as>) => (await user.query(api.billing.status, {})).pro

describe('webhooks', () => {
  test('a signed subscription.active turns Pro on for the customer’s account only', async () => {
    const t = setup()
    const alice = await withCustomer(t)
    expect(await plan(alice)).toBe(false)
    const res = await t.fetch('/dodo/webhook', signed('subscription.active'))
    expect(res.status).toBe(200)
    expect(await plan(alice)).toBe(true)
    expect(await plan(as(t, 'Bob'))).toBe(false)
    const status = await alice.query(api.billing.status, {})
    expect(status.subscription).toMatchObject({ interval: 'month', status: 'active', complimentary: false })
    expect(status.canManage).toBe(true)
  })

  test('a bad signature or another secret is refused and changes nothing', async () => {
    const t = setup()
    const alice = await withCustomer(t)
    const forged = signed('subscription.active', {}, { secret: `whsec_${btoa('someone-else-entirely-0123456789')}` })
    expect((await t.fetch('/dodo/webhook', forged)).status).toBe(401)
    const tampered = signed('subscription.active')
    tampered.body = tampered.body.replace('"active"', '"active" ')
    expect((await t.fetch('/dodo/webhook', tampered)).status).toBe(401)
    expect((await t.fetch('/dodo/webhook', { method: 'POST', body: '{}' })).status).toBe(401)
    expect(await plan(alice)).toBe(false)
  })

  test('other products on the Dodo account and unknown customers are ignored', async () => {
    const t = setup()
    const alice = await withCustomer(t)
    await t.fetch('/dodo/webhook', signed('subscription.active', { product_id: 'pdt_other_app' }))
    await t.fetch('/dodo/webhook', signed('subscription.active', { customer_id: 'cus_stranger', subscription_id: 'sub_9' }))
    expect(await plan(alice)).toBe(false)
    expect(await t.run((ctx) => ctx.db.query('subscriptions').collect())).toHaveLength(0)
  })

  test('the checkout metadata links a subscription when the customer isn’t known yet', async () => {
    const t = setup()
    await t.fetch(
      '/dodo/webhook',
      signed('subscription.active', { customer_id: 'cus_new', product_id: YEARLY, metadata: { settlr_user: 'test|bob' } }),
    )
    const bob = as(t, 'Bob')
    expect(await plan(bob)).toBe(true)
    expect((await bob.query(api.billing.status, {})).subscription?.interval).toBe('year')
  })

  test('a repeated delivery is applied once, and an older event can’t undo a newer one', async () => {
    const t = setup()
    const alice = await withCustomer(t)
    const now = Date.now()
    await t.fetch('/dodo/webhook', signed('subscription.on_hold', { status: 'on_hold' }, { at: new Date(now) }))
    expect(await plan(alice)).toBe(false)
    // The earlier activation arrives late.
    await t.fetch('/dodo/webhook', signed('subscription.active', {}, { at: new Date(now - 60_000) }))
    expect(await plan(alice)).toBe(false)
    const recovered = signed('subscription.active', {}, { at: new Date(now + 60_000), id: 'msg_same' })
    await t.fetch('/dodo/webhook', recovered)
    expect(await plan(alice)).toBe(true)
    // The same webhook id again (a retry) is skipped even if it now says otherwise.
    await t.fetch('/dodo/webhook', signed('subscription.expired', { status: 'expired' }, { at: new Date(now + 120_000), id: 'msg_same' }))
    expect(await plan(alice)).toBe(true)
  })

  test('cancelling keeps Pro until the paid period ends; on hold and expired end it now', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const t = setup()
    const alice = await withCustomer(t)
    await t.fetch('/dodo/webhook', signed('subscription.active'))
    await t.fetch(
      '/dodo/webhook',
      signed('subscription.cancelled', { status: 'cancelled', cancel_at_next_billing_date: true, next_billing_date: DAYS(10) }),
    )
    expect(await plan(alice)).toBe(true)
    // The end of the period is scheduled; run it once it's due.
    const scheduled = await t.run((ctx) => ctx.db.system.query('_scheduled_functions').collect())
    expect(scheduled.map((job) => job.name)).toContain('billing:expire')
    await t.mutation(internal.billing.expire, { subscriptionId: 'sub_1' })
    expect(await plan(alice)).toBe(true)
    vi.setSystemTime(Date.now() + 11 * DAY)
    await t.mutation(internal.billing.expire, { subscriptionId: 'sub_1' })
    expect(await plan(alice)).toBe(false)

    await t.fetch('/dodo/webhook', signed('subscription.active', { subscription_id: 'sub_2' }))
    expect(await plan(alice)).toBe(true)
    await t.fetch('/dodo/webhook', signed('subscription.expired', { subscription_id: 'sub_2', status: 'expired' }))
    expect(await plan(alice)).toBe(false)
  })
})

describe('plans', () => {
  test('a complimentary grant gives Pro and can be taken back', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    await givePro(t, 'Alice')
    const status = await alice.query(api.billing.status, {})
    expect(status.pro).toBe(true)
    expect(status.subscription?.complimentary).toBe(true)
    expect(status.canManage).toBe(false)
    await t.mutation(internal.billing.grant, { userId: 'test|alice', on: false })
    expect(await plan(alice)).toBe(false)
  })

  test('free accounts get a few assistant messages and scans a month; Pro the daily cap', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const t = setup()
    const alice = as(t, 'Alice')
    for (let i = 0; i < FREE_ASSISTANT_PER_MONTH; i++) {
      await alice.mutation(internal.usage.ai, { kind: 'chat' })
    }
    await expect(alice.mutation(internal.usage.ai, { kind: 'chat' })).rejects.toThrow('Settlr Pro')
    // Scans are counted on their own.
    for (let i = 0; i < FREE_SCANS_PER_MONTH; i++) {
      await alice.mutation(internal.usage.ai, { kind: 'scan' })
    }
    await expect(alice.mutation(internal.usage.ai, { kind: 'scan' })).rejects.toThrow('Settlr Pro')
    const usage = (await alice.query(api.billing.status, {})).usage
    expect(usage.assistant?.count).toBe(FREE_ASSISTANT_PER_MONTH)
    expect(usage.scans?.count).toBe(FREE_SCANS_PER_MONTH)

    // Pro lifts the monthly allowance.
    await givePro(t, 'Alice')
    await alice.mutation(internal.usage.ai, { kind: 'chat' })
    await alice.mutation(internal.usage.ai, { kind: 'scan' })

    // And a free month starts again after 30 days.
    await as(t, 'Bob').mutation(internal.usage.ai, { kind: 'chat' })
    for (let i = 1; i < FREE_ASSISTANT_PER_MONTH; i++) await as(t, 'Bob').mutation(internal.usage.ai, { kind: 'chat' })
    await expect(as(t, 'Bob').mutation(internal.usage.ai, { kind: 'chat' })).rejects.toThrow('Settlr Pro')
    vi.setSystemTime(Date.now() + 31 * DAY)
    await as(t, 'Bob').mutation(internal.usage.ai, { kind: 'chat' })
  })

  test('checkout and the portal only return to the site or a trusted origin', () => {
    vi.stubEnv('SITE_URL', 'https://settlr.example.com')
    expect(returnOrigin(undefined)).toBe('https://settlr.example.com')
    expect(returnOrigin('https://settlr.example.com')).toBe('https://settlr.example.com')
    expect(returnOrigin('https://settlr-git-pro-team.vercel.app')).toBe('https://settlr-git-pro-team.vercel.app')
    expect(returnOrigin('https://evil.example.com')).toBe('https://settlr.example.com')
    expect(returnOrigin('https://settlr-x.evil.com/team.vercel.app')).toBe('https://settlr.example.com')
    expect(returnOrigin('https://a.b-team.vercel.app')).toBe('https://settlr.example.com')
    expect(returnOrigin('javascript:alert(1)')).toBe('https://settlr.example.com')
  })

  test('checkout refuses someone who already has Pro', async () => {
    const t = setup()
    await givePro(t, 'Alice')
    await expect(as(t, 'Alice').action(api.billing.checkout, { interval: 'month' })).rejects.toThrow(
      'already have Settlr Pro',
    )
    await expect(as(t, 'Alice').action(api.billing.portal, {})).rejects.toThrow('subscription to manage')
  })
})

describe('what Pro covers', () => {
  const coffee = { description: 'Coffee', amountCents: 450, currency: 'EUR' as const, category: 'food' as const }

  test('adding expenses is never capped on the free plan', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    for (let i = 0; i < 60; i++) await alice.mutation(api.personal.add, { ...coffee, date: today() })
    expect((await alice.query(api.billing.status, {})).pro).toBe(false)
  })

  test('recurring expenses: new ones need Pro', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const recurring = { kind: 'personal' as const, ...coffee, frequency: 'monthly' as const, startDate: today() }
    await expect(alice.mutation(api.recurring.create, recurring)).rejects.toThrow('Recurring expenses are part of Settlr Pro')
    await givePro(t, 'Alice')
    await alice.mutation(api.recurring.create, recurring)
  })

  test('budgets: one free monthly budget; more currencies and category limits are Pro', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    await alice.mutation(api.budgets.set, { currency: 'EUR', amountCents: 50_000 })
    // Changing the one you have stays free.
    await alice.mutation(api.budgets.set, { currency: 'EUR', amountCents: 60_000 })
    await expect(alice.mutation(api.budgets.set, { currency: 'USD', amountCents: 50_000 })).rejects.toThrow('Settlr Pro')
    await expect(
      alice.mutation(api.budgets.setCategory, { currency: 'EUR', category: 'food', amountCents: 10_000 }),
    ).rejects.toThrow('Category budgets are part of Settlr Pro')
    await givePro(t, 'Alice')
    await alice.mutation(api.budgets.set, { currency: 'USD', amountCents: 50_000 })
    await alice.mutation(api.budgets.setCategory, { currency: 'EUR', category: 'food', amountCents: 10_000 })
    // Clearing a limit after a downgrade stays free.
    await t.mutation(internal.billing.grant, { userId: 'test|alice', on: false })
    await alice.mutation(api.budgets.setCategory, { currency: 'EUR', category: 'food', amountCents: null })
  })

  test('group budgets need Pro to set, not to clear; the group sees one a Pro member set', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const groupId = await alice.mutation(api.groups.create, { name: 'Trip', currency: 'INR', members: ['Bob'] })
    await expect(alice.mutation(api.groups.setBudget, { groupId, budgetCents: 100_000 })).rejects.toThrow(
      'Group budgets are part of Settlr Pro',
    )
    await givePro(t, 'Alice')
    await alice.mutation(api.groups.setBudget, { groupId, budgetCents: 100_000 })
    await t.mutation(internal.billing.grant, { userId: 'test|alice', on: false })
    expect((await alice.query(api.groups.get, { groupId }))?.budgetCents).toBe(100_000)
    await alice.mutation(api.groups.setBudget, { groupId, budgetCents: null })
  })

  test('restoring: a week free, 30 days with Pro', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const t = setup()
    const alice = as(t, 'Alice')
    const remove = async () => {
      const expenseId = await alice.mutation(api.personal.add, { ...coffee, date: today() })
      return await alice.mutation(api.personal.remove, { expenseId })
    }
    const recent = await remove()
    await alice.mutation(api.trash.restore, { trashId: recent })
    const old = await remove()
    vi.setSystemTime(Date.now() + 8 * DAY)
    const listed = (await alice.query(api.trash.list, {})).find((row) => row.id === old)!
    expect(listed.restorableUntil).toBeLessThan(Date.now())
    await expect(alice.mutation(api.trash.restore, { trashId: old })).rejects.toThrow('Settlr Pro')
    await givePro(t, 'Alice')
    expect((await alice.query(api.trash.list, {}))[0].restorableUntil).toBeGreaterThan(Date.now())
    await alice.mutation(api.trash.restore, { trashId: old })
  })

  test('the email inbox: making an address needs Pro, and a free account’s goes quiet', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    await expect(alice.mutation(api.profiles.resetInbox, {})).rejects.toThrow('The email inbox is part of Settlr Pro')
    await givePro(t, 'Alice')
    await alice.mutation(api.profiles.resetInbox, {})
    const token = await t.run(async (ctx) => (await ctx.db.query('profiles').first())!.inboxToken!)
    await t.mutation(internal.billing.grant, { userId: 'test|alice', on: false })
    await t.mutation(internal.inbox.receive, { token, from: 'shop@example.com', subject: 'Receipt', text: '₹500' })
    expect(await t.run((ctx) => ctx.db.query('inboxItems').collect())).toHaveLength(0)
  })

  test('AI apps over MCP: tool calls need Pro', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const call = async () =>
      JSON.parse(
        await alice.action(api.mcp.handle, {
          method: 'tools/call',
          params: JSON.stringify({ name: 'list_friends_and_groups', arguments: {} }),
        }),
      ) as { result: { isError: boolean; content: Array<{ text: string }> } }
    const refused = await call()
    expect(refused.result.isError).toBe(true)
    expect(refused.result.content[0].text).toContain('Settlr Pro')
    await givePro(t, 'Alice')
    expect((await call()).result.isError).toBe(false)
  })

  test('billing.plan tracks Pro status without reading AI usage', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    expect(await alice.query(api.billing.plan, {})).toEqual({ pro: false })
    await givePro(t, 'Alice')
    expect(await alice.query(api.billing.plan, {})).toEqual({ pro: true })
    await t.mutation(internal.billing.grant, { userId: 'test|alice', on: false })
    expect(await alice.query(api.billing.plan, {})).toEqual({ pro: false })
  })
})
