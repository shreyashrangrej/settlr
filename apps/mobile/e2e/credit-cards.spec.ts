import { button, expect, fillExpense, openTab, saved, seen, test } from './fixtures'

// Credit cards on the phone: add one with its bill and due days, pay
// expenses with it, and see what the next bill adds up to.

test('add a card, pay with it, and see its next bill', async ({ user: { page } }) => {
  await openTab(page, 'Spending')
  await expect(seen(page, 'See what your next card bill will be')).toBeVisible()
  await button(page, 'Credit cards').click()
  await expect(seen(page, 'No credit cards yet')).toBeVisible()

  // Add Regalia: its page opens, with nothing on the bill yet.
  await button(page, 'Add card').click()
  await page.getByLabel('Card name', { exact: true }).fill('Regalia')
  await page.getByLabel('Last 4 digits (optional)', { exact: true }).fill('4242')
  await button(page, 'Bill generated on: the 15th').click()
  await button(page, '16th').click()
  await expect(button(page, 'Bill generated on: the 16th')).toBeVisible()
  await page.getByLabel('Credit limit (optional)', { exact: true }).fill('10,000')
  await button(page, 'Add card').click()
  await expect(page.getByRole('heading', { name: 'Regalia ··4242' })).toBeVisible()
  await expect(seen(page, 'Bill on the 16th · due the 5th')).toBeVisible()
  await expect(seen(page, 'Nothing on this bill')).toBeVisible()

  // An expense added from the card's page is paid with it.
  await button(page, 'Add expense').click()
  await expect(button(page, 'Paid with: Regalia ··4242')).toBeVisible()
  await fillExpense(page, '1500', 'Fuel')
  await button(page, 'Add expense').click()
  await expect(seen(page, 'Fuel')).toBeVisible()
  await expect(seen(page, '₹1,500', true)).toBeVisible()
  await expect(seen(page, '15% of the ₹10,000 limit')).toBeVisible()

  // With a friend, when you paid, the whole amount goes on the card.
  await page.goBack()
  await page.goBack()
  await openTab(page, 'Friends')
  await button(page, 'Add a friend').click()
  await page.getByLabel('Name', { exact: true }).fill('Sam Carter')
  await button(page, 'Add friend').click()
  await button(page, 'Add expense').click()
  await fillExpense(page, '600', 'Dinner')
  await button(page, 'Paid with: not noted').click()
  await expect(seen(page, 'Your cards')).toBeVisible()
  await button(page, 'Regalia ··4242').click()
  await expect(button(page, 'Paid with: Regalia ··4242')).toBeVisible()
  await button(page, 'Add expense').click()
  await expect(seen(page, 'Dinner')).toBeVisible()

  // The expense says which card, and Spending adds up the next bill.
  await saved(page)
  await seen(page, 'Dinner').click()
  await expect(page.getByRole('heading', { name: 'Dinner' })).toBeVisible()
  await expect(button(page, 'Paid with Regalia ··4242')).toBeVisible()
  await page.goBack()
  await page.goBack()
  await openTab(page, 'Spending')
  await expect(seen(page, '₹2,100 on your next bill')).toBeVisible()

  // Paying Fuel in cash instead takes it off the card.
  await seen(page, 'Fuel').click()
  await button(page, 'Edit').click()
  await expect(button(page, 'Paid with: Regalia ··4242')).toBeVisible()
  await button(page, 'Paid with: Regalia ··4242').click()
  await button(page, 'Cash').click()
  await button(page, 'Save changes').click()
  await expect(seen(page, 'Cash', true)).toBeVisible()
  await page.goBack()
  await expect(seen(page, '₹600 on your next bill')).toBeVisible()

  // The card's list: the next bill, and the one before it.
  await button(page, 'Credit cards').click()
  await expect(seen(page, '1 expense', false)).toBeVisible()
  await button(page, 'Regalia ··4242, next bill so far ₹600').click()
  await expect(seen(page, 'Dinner')).toBeVisible()
  await expect(seen(page, 'Fuel')).toBeHidden()
  await button(page, 'Previous bill').click()
  await expect(seen(page, 'Last bill')).toBeVisible()
  await expect(seen(page, 'Nothing on this bill')).toBeVisible()

  // Editing changes this card; it doesn't add another.
  await button(page, 'Card options').click()
  await button(page, 'Edit').click()
  await expect(page.getByLabel('Card name', { exact: true })).toHaveValue('Regalia')
  await page.getByLabel('Credit limit (optional)', { exact: true }).fill('50k')
  await button(page, 'Save').click()
  await expect(seen(page, 'Enter the limit as an amount, or leave it empty.')).toBeVisible()
  await page.getByLabel('Credit limit (optional)', { exact: true }).fill('')
  await page.getByLabel('Card name', { exact: true }).fill('Regalia Gold')
  await button(page, 'Save').click()
  await expect(page.getByRole('heading', { name: 'Regalia Gold ··4242' })).toBeVisible()

  // Remove it: its expenses stay.
  await button(page, 'Card options').click()
  await button(page, 'Remove card').click()
  await page.getByRole('alert').getByRole('button', { name: 'Remove' }).click()
  await expect(seen(page, 'No credit cards yet')).toBeVisible()
  await page.goBack()
  await expect(seen(page, 'Dinner')).toBeVisible()
})

test('someone else paying keeps your cards out of it', async ({ user: { page } }) => {
  await openTab(page, 'Spending')
  await button(page, 'Credit cards').click()
  await button(page, 'Add card').click()
  await page.getByLabel('Card name', { exact: true }).fill('Amex')
  await button(page, 'Add card').click()
  await expect(page.getByRole('heading', { name: 'Amex' })).toBeVisible()
  await page.goBack()
  await page.goBack()

  await openTab(page, 'Friends')
  await button(page, 'Add a friend').click()
  await page.getByLabel('Name', { exact: true }).fill('Neha Joshi')
  await button(page, 'Add friend').click()
  await button(page, 'Add expense').click()
  await fillExpense(page, '300', 'Snacks')
  await button(page, 'Paid with: not noted').click()
  await expect(button(page, 'Amex')).toBeVisible()
  await button(page, 'Amex').click()

  // Neha paid instead: the card goes, it's just "card".
  await button(page, 'Split equally').click()
  await button(page, 'Paid by Neha').click()
  await button(page, 'Done').click()
  await expect(button(page, 'Paid with: Credit card')).toBeVisible()
  await button(page, 'Paid with: Credit card').click()
  await expect(seen(page, 'Your cards')).toBeHidden()
})
