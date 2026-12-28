import { devices } from '@playwright/test'
import { readFile } from 'node:fs/promises'

import { givePro } from '../../web/e2e/admin'
import { actingAs, button, createGroup, expect, seen, signInFromWelcome, test, uniqueEmail } from './fixtures'

type Call = Awaited<ReturnType<typeof actingAs>>
const today = () => new Date().toISOString().slice(0, 10)
const groupIdOf = (url: string) => new URL(url).pathname.split('/').pop()!

/** Three expenses: You ₹900 and ₹100, Priya (m2) ₹300, all split between everyone. */
async function seed(call: Call, groupId: string, everyone: Array<string>) {
  const base = { groupId, splitAmong: everyone, date: today() }
  await call('groups:addExpense', { ...base, description: 'Dinner at Thalassa', amountCents: 90_000, paidBy: 'm1', category: 'food' })
  await call('groups:addExpense', { ...base, description: 'Airport cab', amountCents: 30_000, paidBy: 'm2', category: 'transport' })
  await call('groups:addExpense', { ...base, description: 'Breakfast', amountCents: 10_000, paidBy: 'm1', category: 'food' })
}

test('editing a group: rename it, add someone, take someone out', async ({ user: { page } }) => {
  await createGroup(page, 'Goa Trip', ['Priya', 'Rohan'])
  await button(page, 'Group options').click()
  await button(page, 'Edit name and members').click()
  await page.getByLabel('Group name').filter({ visible: true }).fill('Goa 2027')
  await page.getByLabel('Add a member').filter({ visible: true }).fill('Ira')
  await button(page, 'Add').click()
  await button(page, 'Edit Rohan').click()
  await button(page, 'Remove').click()
  await expect(page.getByRole('button', { name: 'Edit Rohan' })).toHaveCount(0)
  await button(page, 'Save changes').click()

  await expect(page.getByRole('heading', { name: 'Goa 2027', exact: true })).toBeVisible()
  await expect(page.getByLabel('Members: you, Priya, Ira')).toBeVisible()
})

test('find and sort in a group, its stats, insights and activity', async ({ user: { page, email }, request }) => {
  await createGroup(page, 'Goa Trip', ['Priya'])
  const call = await actingAs(request, email)
  await seed(call, groupIdOf(page.url()), ['m1', 'm2'])
  await expect(page.getByLabel('Total spent: ₹1,300')).toBeVisible()
  await expect(page.getByLabel('Expenses: 3')).toBeVisible()

  // By who paid, then by words on top.
  await button(page, 'Find and sort').click()
  await button(page, 'Paid by you').click()
  await expect(button(page, 'Show 2 expenses')).toBeVisible()
  await page.getByLabel('Search in Goa Trip').fill('dinner')
  await button(page, 'Show 1 expense').click()
  await expect(seen(page, 'Dinner at Thalassa')).toBeVisible()
  await expect(seen(page, 'Airport cab')).toBeHidden()
  await expect(seen(page, 'Breakfast', true)).toBeHidden()
  await button(page, 'Remove filter: Paid by you').click()
  await button(page, 'Remove filter: “dinner”').click()
  await expect(seen(page, 'Airport cab')).toBeVisible()

  // Insights are Pro.
  await button(page, 'Insights').click()
  await expect(page.getByRole('heading', { name: 'Insights come with Pro' })).toBeVisible()
  await button(page, 'Not now').click()
  givePro(email)
  // The pitch is gone and the plan has arrived once this opens the page.
  await expect(async () => {
    await button(page, 'Insights').click({ timeout: 2_000 })
    await expect(page.getByRole('heading', { name: 'By month' })).toBeVisible({ timeout: 2_000 })
  }).toPass()
  await expect(page.getByLabel('You paid ₹1,000, share ₹650')).toBeVisible()
  await expect(page.getByLabel('Priya paid ₹300, share ₹650')).toBeVisible()
  await expect(seen(page, '77%')).toBeVisible()
  await button(page, 'Back to Goa Trip').click()

  await button(page, 'Activity').click()
  await expect(seen(page, /added Airport cab/)).toBeVisible()
  await seen(page, /added Dinner at Thalassa/).click()
  await expect(page.getByRole('heading', { name: 'Dinner at Thalassa' })).toBeVisible()
})

test('a group budget is Pro, and shows what’s left', async ({ user: { page, email }, request }) => {
  await createGroup(page, 'Goa Trip', ['Priya'])
  await button(page, 'Group options').click()
  await button(page, 'Group budget').click()
  await expect(page.getByRole('heading', { name: 'Group budgets come with Pro' })).toBeVisible()
  await button(page, 'Not now').click()
  givePro(email)
  await seed(await actingAs(request, email), groupIdOf(page.url()), ['m1', 'm2'])
  await expect(page.getByLabel('Total spent: ₹1,300')).toBeVisible()

  await button(page, 'Group options').click()
  await button(page, 'Group budget').click()
  await page.getByLabel('Amount in INR').fill('2000')
  await button(page, 'Save budget').click()
  await expect(seen(page, '₹700 left')).toBeVisible()
  await button(page, 'Group budget').click()
  await page.getByLabel('Amount in INR').fill('1000')
  await button(page, 'Save budget').click()
  await expect(seen(page, '₹300 over')).toBeVisible()
  await button(page, 'Group budget').click()
  await button(page, 'Remove budget').click()
  await expect(seen(page, '₹300 over')).toBeHidden()
})

test('exporting a group, deleting a payment, then archiving and deleting the group', async ({ user: { page, email }, request }) => {
  await createGroup(page, 'Goa Trip', ['Priya'])
  const groupId = groupIdOf(page.url())
  const call = await actingAs(request, email)
  await seed(call, groupId, ['m1', 'm2'])
  await call('groups:addPayment', { groupId, from: 'm2', to: 'm1', amountCents: 20_000, date: today() })
  await expect(page.getByLabel('Total spent: ₹1,300')).toBeVisible()

  await button(page, 'Group options').click()
  await button(page, 'Export CSV').click()
  const download = page.waitForEvent('download')
  await button(page, 'Save to phone').click()
  const file = await download
  expect(file.suggestedFilename()).toBe('goa-trip.csv')
  const lines = (await readFile(await file.path(), 'utf8')).trim().split('\n')
  expect(lines).toHaveLength(5)
  expect(lines.join('\n')).toContain('Dinner at Thalassa')
  await expect(seen(page, 'Saved to your phone')).toBeVisible()

  // Priya owed 350; without her payment, 350 again.
  await button(page, 'Balances').click()
  await expect(seen(page, '₹150').first()).toBeVisible()
  await button(page, 'Delete payment: Priya paid you ₹200').click()
  await page.getByRole('alert').getByRole('button', { name: 'Delete' }).click()
  await expect(seen(page, 'Payment deleted')).toBeVisible()
  await expect(seen(page, '₹350')).toBeVisible()
  await button(page, 'Back to Goa Trip').click()

  await button(page, 'Group options').click()
  await button(page, 'Archive group').click()
  await expect(seen(page, 'Settle up everyone before archiving the group.')).toBeVisible()
  await call('groups:addPayment', { groupId, from: 'm2', to: 'm1', amountCents: 35_000, date: today() })
  await expect(seen(page, 'all square')).toBeVisible()
  await button(page, 'Group options').click()
  await button(page, 'Archive group').click()
  await expect(seen(page, 'Group archived')).toBeVisible()
  await button(page, 'Group options').click()
  await button(page, 'Delete group').click()
  await page.getByRole('alert').getByRole('button', { name: 'Delete' }).click()
  await expect(seen(page, 'Deleted Goa Trip')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Groups', exact: true, level: 1 })).toBeVisible()
})

test('a join link opened while signed out joins as the member it names, once', async ({ user: { page }, browser }) => {
  await createGroup(page, 'Goa Trip', ['Priya', 'Rohan'])
  await button(page, 'Group options').click()
  await button(page, 'Invite and share').click()
  await page.getByRole('switch', { name: 'Join link' }).click()
  const shown = await seen(page, /\/join\//).textContent()
  const path = shown!.slice(shown!.indexOf('/join/'))

  // Priya opens it on their own phone, signed out: it's there after signing in.
  const phone = await browser.newContext({ ...devices['Pixel 7'], baseURL: 'http://localhost:3200' })
  const priya = await phone.newPage()
  await priya.goto(path)
  await signInFromWelcome(priya, uniqueEmail('priya'), false)
  await expect(priya.getByRole('heading', { name: 'Goa Trip' })).toBeVisible()
  await expect(seen(priya, '3 people · INR')).toBeVisible()
  await button(priya, 'I’m Priya').click()
  await button(priya, 'Join as Priya').click()
  await expect(seen(priya, 'You’re in Goa Trip')).toBeVisible()
  await expect(button(priya, 'Add expense to Goa Trip')).toBeVisible()

  // Next one: Priya is taken. A new link stops the old one.
  const other = await (await browser.newContext({ ...devices['Pixel 7'], baseURL: 'http://localhost:3200' })).newPage()
  await other.goto(path)
  await signInFromWelcome(other, uniqueEmail('dev'), false)
  await expect(button(other, 'I’m Rohan')).toBeVisible()
  await expect(other.getByRole('button', { name: 'I’m Priya' })).toHaveCount(0)
  await button(page, 'New join link').click()
  await expect(seen(other, 'This invite link doesn’t work')).toBeVisible()
  await phone.close()
  await other.context().close()
})
