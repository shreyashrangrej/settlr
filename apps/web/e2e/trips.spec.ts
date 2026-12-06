import { addExpense, expect, test } from './fixtures'

// A date `days` from today, in this machine's time zone (the browser's).
function day(days: number) {
  const d = new Date()
  d.setDate(d.getDate() + days)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

// Trip mode, stay dates and Trip Wrapped.
test('a trip with stay dates: the day card, who was there, nights stayed and Wrapped', async ({ user }) => {
  const { page } = user
  await page.goto('/groups/new')
  await page.getByLabel('Name').fill('Goa')
  await page.getByRole('textbox', { name: 'Member 2' }).fill('Bob')
  await page.getByLabel('First day').fill(day(-1))
  await page.getByLabel('Last day').fill(day(2))
  await page.getByRole('button', { name: 'Create group' }).click()
  await page.waitForURL(/\/groups\/[^/]+$/)
  const main = page.getByRole('main')
  await expect(main.getByText('Day 2 of 4')).toBeVisible()

  // Bob arrives tomorrow.
  await main.getByRole('link', { name: 'Edit group' }).click()
  await main.getByLabel('Bob arrived').fill(day(1))
  await main.getByRole('button', { name: 'Save changes' }).click()
  await page.waitForURL(/\/groups\/[^/]+$/)

  await main.getByRole('button', { name: 'Add expense' }).click()
  const dialog = page.getByRole('dialog')
  // Today it's split with whoever is there: not Bob yet.
  await expect(dialog.getByRole('checkbox', { name: /Bob/ })).not.toBeChecked()
  await expect(dialog.getByRole('checkbox', { name: /You/ })).toBeChecked()
  // Shares by nights stayed: the whole trip is 3 nights, Bob's is 1.
  await dialog.getByRole('tab', { name: 'Shares' }).click()
  await dialog.getByRole('button', { name: 'By nights stayed' }).click()
  await expect(dialog.getByLabel('You: shares')).toHaveValue('3')
  await expect(dialog.getByLabel('Bob: shares')).toHaveValue('1')
  await dialog.getByRole('button', { name: 'Cancel' }).click()

  await addExpense(page, '40', 'Beach shack')
  await addExpense(page, '40', 'Beach shack')
  await main.getByRole('button', { name: 'More group actions' }).click()
  await page.getByRole('menuitem', { name: 'Trip Wrapped' }).click()
  await page.waitForURL(/\/wrapped$/)
  await expect(main.getByRole('heading', { name: /80\.00/ })).toBeVisible()
  await expect(main.getByText('Bought most often')).toBeVisible()
  await expect(main.getByRole('link', { name: 'Share on WhatsApp' })).toHaveAttribute('href', /Goa%20Wrapped/)
})
