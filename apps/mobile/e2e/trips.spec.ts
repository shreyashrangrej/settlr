import { button, expect, fillExpense, seen, test } from './fixtures'

/** The phone's date `days` from today, as YYYY-MM-DD (the browser runs on this machine's clock). */
function day(days: number) {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

test('a trip: dates on a new group, who was there when, then Trip Wrapped', async ({ user: { page } }) => {
  await page.getByRole('tab', { name: 'Groups' }).click()
  await button(page, 'New group').click()
  await page.getByLabel('Group name').fill('Goa Trip')
  for (const member of ['Priya', 'Rohan']) {
    await page.getByLabel('Add a member').fill(member)
    await button(page, 'Add').click()
  }
  await page.getByRole('switch', { name: 'It’s a trip' }).click()
  await page.getByLabel('First day', { exact: true }).fill(day(-1))
  await page.getByLabel('Last day', { exact: true }).fill(day(2))
  await button(page, 'Create group').click()
  await expect(page.getByRole('heading', { name: 'Goa Trip', exact: true })).toBeVisible()

  // Trip mode: which day it is.
  await expect(seen(page, 'Day 2 of 4')).toBeVisible()

  // Rohan left yesterday.
  await button(page, 'Group options').click()
  await seen(page, 'Trip dates').click()
  await expect(page.getByRole('heading', { name: 'Trip dates' })).toBeVisible()
  await expect(page.getByLabel('First day', { exact: true })).toHaveValue(day(-1))
  await page.getByLabel('Rohan left', { exact: true }).fill(day(-1))
  await button(page, 'Save dates').click()
  await expect(seen(page, 'Day 2 of 4')).toBeVisible()

  // So today's lunch is split between you and Priya only.
  await button(page, 'Add expense to Goa Trip').click()
  await fillExpense(page, '900', 'Beach shack lunch')
  await expect(seen(page, '₹450 each · 2 people · you lend ₹450')).toBeVisible()
  await expect(button(page, 'Equally · 2')).toBeVisible()
  await button(page, 'Add expense').click()
  await expect(seen(page, 'You paid ₹900 · 2 people')).toBeVisible()

  // The villa, by nights stayed: you 3, Priya 3, Rohan 0 (he left the first day).
  await button(page, 'Add expense to Goa Trip').click()
  await fillExpense(page, '600', 'Villa')
  await button(page, 'Equally · 2').click()
  await page.getByRole('tab', { name: 'Shares' }).click()
  await button(page, 'By nights stayed').click()
  await expect(button(page, 'Done')).toBeEnabled()
  await button(page, 'Done').click()
  await expect(seen(page, 'you lend ₹300')).toBeVisible()
  await button(page, 'Add expense').click()
  await expect(seen(page, 'Villa')).toBeVisible()

  // Trip Wrapped.
  await button(page, 'Trip Wrapped').click()
  await expect(seen(page, '₹1,500', true)).toBeVisible()
  await expect(seen(page, /^2 expenses · ₹500 a person/)).toBeVisible()
  await expect(seen(page, 'Biggest splurge')).toBeVisible()
  await expect(seen(page, '₹900 on', false)).toBeVisible()
  // Rohan left before the villa nights, so his share is nothing.
  await expect(seen(page, 'Share ₹0', true)).toBeVisible()
  await expect(seen(page, 'Who paid what')).toBeVisible()
  await expect(button(page, 'Share on WhatsApp')).toBeVisible()
})
