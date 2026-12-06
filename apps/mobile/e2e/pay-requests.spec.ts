import type { APIRequestContext } from '@playwright/test'

import { E2E } from '../../web/e2e/state.mjs'
import { button, createGroup, expect, fillExpense, seen, test } from './fixtures'

/** What the pay link shows anyone who opens it (no sign-in). */
async function payLink(request: APIRequestContext, token: string) {
  const result = await request.post(`${E2E.convexUrl}/api/query`, {
    headers: { 'content-type': 'application/json' },
    data: { path: 'payLinks:get', args: { token }, format: 'json' },
  })
  return ((await result.json()) as { value: { payerName: string; amountCents: number; where: string | null } }).value
}

const PAY_URL = /http:\/\/localhost:3200\/pay\/([0-9a-f]{32})$/

test('ask someone in a group to pay, with a pay link on WhatsApp', async ({ user: { page }, request }) => {
  await createGroup(page, 'Goa Trip', ['Priya'])
  await button(page, 'Add expense to Goa Trip').click()
  await fillExpense(page, '900', 'Dinner at Thalassa')
  await button(page, 'Add expense').click()
  await expect(seen(page, 'Priya pays you in the plan')).toBeVisible()

  await button(page, 'Settle up').click()
  await button(page, 'Request ₹450 from Priya').click()
  const message = page.getByLabel('Message', { exact: true }).filter({ visible: true }).first()
  await expect(message).toHaveValue(/^Hi Priya! For Goa Trip you owe me ₹450\. Here’s what it’s for/)
  await expect(message).toHaveValue(PAY_URL)
  await expect(button(page, 'Send on WhatsApp')).toBeVisible()

  // The link shows Priya what she owes, without signing in.
  const token = PAY_URL.exec(await message.inputValue())![1]!
  expect(await payLink(request, token)).toMatchObject({ payerName: 'Priya', amountCents: 450_00, where: 'Goa Trip' })

  // The whole plan goes to the group's chat too.
  await button(page, 'Close').click({ position: { x: 20, y: 40 } })
  await button(page, 'Share plan on WhatsApp').click()
  await expect(page.getByLabel('Message', { exact: true }).filter({ visible: true }).first()).toHaveValue(
    /^Goa Trip: to settle up\n• Priya → .+: ₹450$/,
  )
})

test('ask a friend to pay from their page', async ({ user: { page }, request }) => {
  await page.getByRole('tab', { name: 'Friends' }).click()
  await button(page, 'Add a friend').click()
  await page.getByLabel('Name', { exact: true }).fill('Sam Carter')
  await button(page, 'Add friend').click()
  await button(page, 'Add expense').click()
  await fillExpense(page, '1200', 'Coffee beans')
  await button(page, 'Add expense').click()
  await expect(seen(page, 'Coffee beans')).toBeVisible()

  await button(page, 'Request ₹600 from Sam Carter').click()
  const message = page.getByLabel('Message', { exact: true }).filter({ visible: true }).first()
  await expect(message).toHaveValue(/^Hi Sam! You owe me ₹600\./)
  const token = PAY_URL.exec(await message.inputValue())![1]!
  expect(await payLink(request, token)).toMatchObject({ payerName: 'Sam Carter', amountCents: 600_00, where: null })
})
