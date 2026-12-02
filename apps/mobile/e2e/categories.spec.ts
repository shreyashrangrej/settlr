import { givePro } from '../../web/e2e/admin'
import { button, expect, fillExpense, mutationAs, seen, test } from './fixtures'

// Categories on the phone: the new built-ins (guessed from the
// description), and your own (made on the web) in the picker, Spending and
// the budget's limits.
test('a custom category made on the web is picked, totalled and budgeted', async ({
  user: { page, email },
  request,
}) => {
  // Your own categories and category budgets are Settlr Pro.
  givePro(email)
  await mutationAs(request, email, 'categories:create', {
    name: 'Pets',
    icon: 'paw-print',
    hue: 'amber',
  })

  // A new built-in, guessed from the description.
  await button(page, 'Add expense').click()
  await fillExpense(page, '649', 'Netflix')
  await expect(button(page, 'Category: Subscriptions')).toBeVisible()
  await button(page, 'Add expense').click()
  await expect(seen(page, 'Netflix')).toBeVisible()

  // Yours, from the category sheet.
  await button(page, 'Add expense').click()
  await fillExpense(page, '1500', 'Kibble')
  await button(page, 'Change category').click()
  await button(page, 'Pets').click()
  await expect(button(page, 'Category: Pets')).toBeVisible()
  await button(page, 'Add expense').click()
  await expect(seen(page, 'Kibble')).toBeVisible()

  // Spending totals by it.
  await page.getByRole('tab', { name: 'Spending' }).click()
  await expect(seen(page, 'By category')).toBeVisible()
  await expect(seen(page, 'Pets', true)).toBeVisible()
  await expect(seen(page, 'Subscriptions', true)).toBeVisible()

  // And the budget can limit it.
  await button(page, 'Budget').click()
  await button(page, 'Set a budget').click()
  await page.getByLabel('Amount in INR').fill('10000')
  await button(page, 'Save').click()
  await button(page, 'Set Pets limit').click()
  await page.getByLabel('Amount in INR').fill('2000')
  await button(page, 'Save').click()
  await expect(button(page, 'Change Pets limit')).toBeVisible()
  await expect(seen(page, 'of ₹2,000')).toBeVisible()
})
