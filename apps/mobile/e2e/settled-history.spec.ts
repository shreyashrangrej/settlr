import { button, expect, fillExpense, openTab, saved, seen, slide, test } from './fixtures'

// Settled history: on a friend's page, everything up to the last time you
// were square folds away under "Settled up on …".

test('a friend’s settled history folds away, and opens again', async ({ user: { page } }) => {
  await openTab(page, 'Friends')
  await button(page, 'Add a friend').click()
  await page.getByLabel('Name', { exact: true }).fill('Sam Carter')
  await button(page, 'Add friend').click()
  await button(page, 'Add expense').click()
  await fillExpense(page, '1200', 'Coffee beans')
  await button(page, 'Add expense').click()
  await expect(seen(page, 'Coffee beans')).toBeVisible()

  await page.goBack()
  await openTab(page, 'Home')
  await button(page, 'Record payment from Sam Carter').click()
  await slide(page, button(page, 'Slide to record ₹600'))
  await expect(page.getByRole('heading', { name: 'All square with Sam' })).toBeVisible()
  await button(page, 'Done').click()

  await openTab(page, 'Friends')
  await seen(page, 'Sam Carter').click()
  await expect(seen(page, 'All settled up')).toBeVisible()
  await expect(seen(page, 'Coffee beans')).toBeHidden()

  // Something new stays open above the folded history.
  await button(page, 'Add expense').click()
  await fillExpense(page, '300', 'Auto ride')
  await button(page, 'Add expense').click()
  await saved(page)
  await expect(seen(page, 'Auto ride')).toBeVisible()
  await expect(seen(page, 'Coffee beans')).toBeHidden()
  await expect(seen(page, /^Settled up on /)).toBeVisible()

  await button(page, 'Show settled').click()
  await expect(seen(page, 'Coffee beans')).toBeVisible()
  await expect(seen(page, /^Settled · /)).toBeVisible()
  await button(page, 'Hide settled').click()
  await expect(seen(page, 'Coffee beans')).toBeHidden()
})
