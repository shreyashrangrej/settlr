import { readFile } from 'node:fs/promises'

import { givePro } from '../../web/e2e/admin'
import { actingAs, button, expect, seen, test } from './fixtures'

const today = () => new Date().toISOString().slice(0, 10)
const background = (page: import('@playwright/test').Page) =>
  page.getByRole('heading', { name: 'Appearance' }).evaluate((el) => getComputedStyle(el).color)

test('appearance: dark for everyone, colours, tones and fonts with Pro', async ({ user: { page, email } }) => {
  await button(page, 'Profile and settings').click()
  await seen(page, 'Appearance', true).click()
  const light = await background(page)
  await page.getByRole('tab', { name: 'Dark' }).click()
  await expect(page.getByRole('tab', { name: 'Dark' })).toHaveAttribute('aria-selected', 'true')
  await expect.poll(() => background(page)).not.toBe(light)

  const accent = page.getByRole('radiogroup', { name: 'Accent colour' }).getByRole('radio')
  await expect(accent.first()).toBeChecked()
  await accent.nth(2).click()
  await expect(page.getByRole('heading', { name: 'Make it yours with Pro' })).toBeVisible()
  await button(page, 'Not now').click()
  await expect(accent.first()).toBeChecked()

  givePro(email)
  await expect(async () => {
    await accent.nth(2).click({ timeout: 2_000 })
    await expect(accent.nth(2)).toBeChecked({ timeout: 1_000 })
  }).toPass()
  await page.getByRole('radio', { name: 'Warm' }).click()
  const font = page.getByRole('radiogroup', { name: 'Font' }).getByRole('radio').nth(1)
  await font.click()
  await expect(font).toBeChecked()

  // Pro ends: back to the free look.
  givePro(email, false)
  await expect(accent.first()).toBeChecked()
  await expect(page.getByRole('tab', { name: 'Dark' })).toHaveAttribute('aria-selected', 'true')
})

test('importing a Splitwise file makes the group with its balances', async ({ user: { page } }) => {
  await button(page, 'Profile and settings').click()
  await seen(page, 'Import from Splitwise', true).click()
  const pick = async (name: string, text: string, press: string) => {
    const chooser = page.waitForEvent('filechooser')
    await button(page, press).click()
    await (await chooser).setFiles({ name, mimeType: 'text/csv', buffer: Buffer.from(text) })
  }
  await pick('notes.csv', 'Name,Amount\nx,1', 'Choose the file')
  await expect(seen(page, /doesn’t look like a Splitwise export/)).toBeVisible()

  const file = `Date,Description,Category,Cost,Currency,Alice,Bob

2026-11-01,Dinner,Dining out,900.00,INR,450.00,-450.00
2026-11-02,Bob paid Alice,Payment,150.00,INR,-150.00,150.00
2026-11-03,Odd one,General,abc,INR,0.00,0.00
`
  await pick('Flat_4B_2026-11-26_export.csv', file, 'Choose the file')
  await expect(page.getByLabel('Group name').filter({ visible: true })).toHaveValue('Flat 4B')
  await expect(seen(page, '1 row can’t come over')).toBeVisible()
  await expect(button(page, 'Pick which one is you')).toBeDisabled()
  await button(page, 'Alice').click()
  await button(page, 'Import 2 rows').click()

  await expect(page.getByRole('heading', { name: 'Flat 4B', exact: true })).toBeVisible()
  await expect(seen(page, 'Dinner')).toBeVisible()
  await expect(seen(page, '₹300', true)).toBeVisible()
})

test('exporting a month, and the apps connected to the account', async ({ user: { page, email }, request }) => {
  const call = await actingAs(request, email)
  await call('personal:add', { description: 'Dosa', currency: 'INR', category: 'food', amountCents: 50_000, date: today() })
  await button(page, 'Profile and settings').click()
  await seen(page, 'Export CSV', true).click()
  const download = page.waitForEvent('download')
  await button(page, 'Save to phone').click()
  const file = await download
  expect(file.suggestedFilename()).toBe(`settlr-${today().slice(0, 7)}.csv`)
  expect(await readFile(await file.path(), 'utf8')).toContain('Dosa')

  await seen(page, 'Connected apps', true).click()
  await expect(seen(page, 'Nothing connected')).toBeVisible()
  await expect(seen(page, /\/api\/mcp$/)).toBeVisible()
})

test('saved assistant chats are opened and deleted', async ({ user: { page, email }, request }) => {
  const call = await actingAs(request, email)
  const reply = 'You spent ₹3,350 on food this month.'
  await call('chats:append', { chatId: null, user: 'How much on food?', reply, memo: '', events: '[]' })
  await page.goto('/assistant')
  await button(page, 'Your chats').click()
  await button(page, 'Open chat: How much on food?').click()
  await expect(seen(page, reply)).toBeVisible()
  await button(page, 'New chat').click()
  await expect(seen(page, reply)).toBeHidden()
  await button(page, 'Your chats').click()
  await button(page, 'Delete chat: How much on food?').click()
  await expect(seen(page, 'No saved chats')).toBeVisible()
})
