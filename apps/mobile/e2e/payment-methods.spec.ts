import { button, expect, fillExpense, openTab, saved, seen, slide, test } from './fixtures'

// How an expense or a settle-up payment was paid: cash, UPI or a card.

test('an expense records how it was paid, and editing changes it', async ({ user: { page } }) => {
  await openTab(page, 'Spending')
  await button(page, 'Add expense').click()
  await fillExpense(page, '250', 'Veg market')
  await button(page, 'Paid with: not noted').click()
  await button(page, 'UPI').click()
  await expect(button(page, 'Paid with: UPI')).toBeVisible()
  await button(page, 'Add expense').click()

  await saved(page)
  await seen(page, 'Veg market').click()
  await expect(page.getByRole('heading', { name: 'Veg market' })).toBeVisible()
  await expect(seen(page, 'UPI', true)).toBeVisible()

  // The edit sheet starts from it.
  await button(page, 'Edit').click()
  await expect(seen(page, 'Edit expense')).toBeVisible()
  await expect(button(page, 'Paid with: UPI')).toBeVisible()
  await button(page, 'Paid with: UPI').click()
  await button(page, 'Credit card').click()
  await button(page, 'Save changes').click()
  await expect(seen(page, 'Credit card', true)).toBeVisible()
  await expect(seen(page, 'UPI', true)).toBeHidden()
})

test('settling up with a friend in cash shows on the payment', async ({ user: { page } }) => {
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
  await button(page, 'Paid with Cash').click()
  await expect(button(page, 'Paid with Cash')).toHaveAttribute('aria-selected', 'true')
  await slide(page, button(page, 'Slide to record ₹600'))
  await expect(page.getByRole('heading', { name: 'All square with Sam' })).toBeVisible()
  await button(page, 'Done').click()

  await openTab(page, 'Friends')
  await seen(page, 'Sam Carter').click()
  // That squared it, so the ledger is folded away as settled history.
  await button(page, 'Show settled').click()
  await expect(seen(page, /· Cash/)).toBeVisible()
})
