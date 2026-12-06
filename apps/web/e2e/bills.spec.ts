import { createGroup, expect, test } from './fixtures'

// "Claim your items": a bill shared from the expense dialog, where each
// person taps what they had (signed in or not), saved as an itemised expense.
test('the table claims its items, then the bill is saved as an expense', async ({ user, browser }) => {
  const { page } = user
  await createGroup(page, 'Bill night', ['Bob'])

  await page.getByRole('main').getByRole('button', { name: 'Add expense' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Description').fill('Pizza place')
  await dialog.getByRole('tab', { name: 'Items' }).click()
  await dialog.getByLabel('Item 1 name').fill('Pizza')
  await dialog.getByLabel('Item 1 price').fill('60')
  await dialog.getByRole('button', { name: 'Add item' }).click()
  await dialog.getByLabel('Item 2 name').fill('Beer')
  await dialog.getByLabel('Item 2 price').fill('30')
  await dialog.getByRole('button', { name: 'Share bill' }).click()
  await page.waitForURL(/\/bill\/\w+$/)
  const url = page.url()

  // Signed in and in the group: already "you".
  await expect(page.getByRole('button', { name: /Alice Test$/ })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: /^Pizza, / }).click()
  await expect(page.getByRole('button', { name: /^Pizza, / })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'Save as expense' })).toBeDisabled()

  // Bob, signed out, picks himself and claims the beer and half the pizza.
  const context = await browser.newContext()
  const bob = await context.newPage()
  await bob.goto(url)
  await bob.getByRole('button', { name: /Bob$/ }).click()
  await bob.getByRole('button', { name: /^Beer, / }).click()
  await bob.getByRole('button', { name: /^Pizza, / }).click()
  await expect(bob.getByRole('button', { name: /^Pizza, / })).toContainText('Alice Test, Bob')
  await expect(bob.getByRole('button', { name: 'Save as expense' })).toHaveCount(0)
  await context.close()

  await expect(page.getByText('Every item is claimed.')).toBeVisible()
  await page.getByRole('button', { name: 'Save as expense' }).click()
  await page.waitForURL(/\/groups\/[^/]+$/)
  const main = page.getByRole('main')
  await expect(main.getByText('Pizza place')).toBeVisible()
  // Bob had 30 of pizza and 30 of beer.
  await expect(main.getByRole('listitem').filter({ hasText: 'Bob' }).filter({ hasText: '60.00' }).first()).toBeVisible()
})
