import { button, createGroup, expect, fillExpense, openTab, saved, seen, slide, test } from './fixtures'
import type { Page } from '@playwright/test'

// Bank accounts on the phone: add one with its balance, pay by UPI from it,
// and see the balance go down, and come back when that changes.

/** From Spending: adds a bank and ends on its page. */
async function addBank(page: Page, name: string, balance: string, last4 = '') {
  await openTab(page, 'Spending')
  await button(page, 'Bank accounts').click()
  await button(page, 'Add bank').click()
  await page.getByLabel('Bank name', { exact: true }).fill(name)
  if (last4) await page.getByLabel('Last 4 digits (optional)', { exact: true }).fill(last4)
  await page.getByLabel('Balance now', { exact: true }).fill(balance)
  await button(page, 'Add bank').click()
  await expect(page.getByRole('heading', { name: last4 ? `${name} ··${last4}` : name })).toBeVisible()
}

test('paying by UPI from a bank takes it off its balance', async ({ user: { page } }) => {
  await openTab(page, 'Spending')
  await expect(seen(page, 'Keep your balances up to date as you pay by UPI')).toBeVisible()
  await button(page, 'Bank accounts').click()
  await expect(seen(page, 'No bank accounts yet')).toBeVisible()

  // A balance that isn't an amount is refused.
  await button(page, 'Add bank').click()
  await page.getByLabel('Bank name', { exact: true }).fill('HDFC')
  await page.getByLabel('Last 4 digits (optional)', { exact: true }).fill('1234')
  await page.getByLabel('Balance now', { exact: true }).fill('10k')
  await button(page, 'Add bank').click()
  await expect(seen(page, 'Enter the balance as an amount, like 12500.')).toBeVisible()
  await page.getByLabel('Balance now', { exact: true }).fill('10,000')
  await button(page, 'Add bank').click()
  await expect(page.getByRole('heading', { name: 'HDFC ··1234' })).toBeVisible()
  await expect(seen(page, '₹10,000', true)).toBeVisible()
  await expect(seen(page, 'Nothing paid from it yet')).toBeVisible()

  // Added from the account's page, it's paid from it.
  await button(page, 'Add expense').click()
  await expect(button(page, 'Paid with: HDFC ··1234')).toBeVisible()
  await fillExpense(page, '1500', 'Fuel')
  await button(page, 'Add expense').click()
  await expect(seen(page, '₹8,500', true)).toBeVisible()
  await expect(seen(page, '−₹1,500', true)).toBeVisible()

  // The expense says which bank. Paying more from it takes only the difference.
  await seen(page, 'Fuel').click()
  await expect(button(page, 'Paid with HDFC ··1234')).toBeVisible()
  await button(page, 'Edit').click()
  await expect(button(page, 'Paid with: HDFC ··1234')).toBeVisible()
  await button(page, 'Paid with: HDFC ··1234').click()
  await expect(seen(page, 'Balance ₹8,500')).toBeVisible()
  // In cash instead: the money goes back.
  await button(page, 'Cash').click()
  await button(page, 'Save changes').click()
  await expect(seen(page, 'Cash', true)).toBeVisible()
  await page.goBack()
  await expect(seen(page, '₹10,000', true)).toBeVisible()
  await expect(seen(page, 'Nothing paid from it yet')).toBeVisible()

  // With a friend, picked under Paid with: the whole amount comes off, not your half.
  await page.goBack()
  await page.goBack()
  await openTab(page, 'Friends')
  await button(page, 'Add a friend').click()
  await page.getByLabel('Name', { exact: true }).fill('Sam Carter')
  await button(page, 'Add friend').click()
  await button(page, 'Add expense').click()
  await fillExpense(page, '600', 'Dinner')
  await button(page, 'Paid with: not noted').click()
  await expect(seen(page, 'UPI from your bank')).toBeVisible()
  await button(page, 'HDFC ··1234').click()
  await expect(button(page, 'Paid with: HDFC ··1234')).toBeVisible()
  await button(page, 'Add expense').click()
  await expect(seen(page, 'Dinner')).toBeVisible()
  await saved(page)
  await page.goBack()
  await openTab(page, 'Spending')
  await expect(seen(page, '₹9,400 in HDFC')).toBeVisible()

  // Deleting it puts the money back.
  await seen(page, 'Dinner').click()
  await expect(button(page, 'Paid with HDFC ··1234')).toBeVisible()
  await button(page, 'Delete').click()
  await page.getByRole('alert').getByRole('button', { name: 'Delete' }).click()
  await expect(seen(page, '₹10,000 in HDFC')).toBeVisible()

  // Money came in: edit the balance. The currency can't change.
  await button(page, 'Bank accounts').click()
  await button(page, 'HDFC ··1234, balance ₹10,000').click()
  await button(page, 'Edit balance').click()
  await expect(page.getByLabel('Balance (INR)', { exact: true })).toHaveValue('10000')
  await page.getByLabel('Balance (INR)', { exact: true }).fill('-250.50')
  await button(page, 'Save').click()
  await expect(seen(page, '−₹250.50', true)).toBeVisible()
  await expect(seen(page, 'Overdrawn', true)).toBeVisible()

  await button(page, 'Bank options').click()
  await button(page, 'Remove bank account').click()
  await page.getByRole('alert').getByRole('button', { name: 'Remove' }).click()
  await expect(seen(page, 'No bank accounts yet')).toBeVisible()
})

test('settling up by UPI comes off the bank, and an edited payment follows', async ({ user: { page } }) => {
  await addBank(page, 'SBI', '5000')
  await page.goBack()
  await page.goBack()

  await openTab(page, 'Friends')
  await button(page, 'Add a friend').click()
  await page.getByLabel('Name', { exact: true }).fill('Neha Joshi')
  await button(page, 'Add friend').click()
  await button(page, 'Add expense').click()
  await fillExpense(page, '800', 'Tickets')
  // Neha paid: none of your banks are offered.
  await button(page, 'Split equally').click()
  await button(page, 'Paid by Neha').click()
  await button(page, 'Done').click()
  await button(page, 'Paid with: not noted').click()
  await expect(button(page, 'UPI')).toBeVisible()
  await expect(seen(page, 'UPI from your bank')).toBeHidden()
  await button(page, 'UPI').click()
  await button(page, 'Add expense').click()
  await expect(seen(page, 'Tickets')).toBeVisible()
  await saved(page)

  // Settle your ₹400 by UPI from SBI. The banks show only for UPI.
  await button(page, 'Settle up').click()
  await button(page, 'Paid with Cash').click()
  await expect(button(page, 'From SBI')).toBeHidden()
  await button(page, 'Paid with UPI').click()
  await button(page, 'From SBI').click()
  await slide(page, page.getByRole('button', { name: /^Slide to record/ }))
  await expect(seen(page, /settled|square/i)).toBeVisible()
  await button(page, 'Done').click()

  // The payment has the bank. Correcting the amount takes only the difference.
  await button(page, 'Show settled').click()
  await seen(page, 'You paid Neha').click()
  await expect(button(page, 'From SBI')).toHaveAttribute('aria-selected', 'true')
  await expect(seen(page, 'SBI · ₹4,600')).toBeVisible()
  await page.getByLabel('Amount paid', { exact: true }).fill('300')
  await button(page, 'Save').click()
  await page.goBack()
  await openTab(page, 'Spending')
  await expect(seen(page, '₹4,700 in SBI')).toBeVisible()

  // The account lists the payment, and opens the friend.
  await button(page, 'Bank accounts').click()
  await button(page, 'SBI, balance ₹4,700').click()
  await expect(seen(page, '−₹300', true)).toBeVisible()
  await seen(page, 'You paid Neha Joshi').click()
  await expect(page.getByRole('heading', { name: 'Neha Joshi' })).toBeVisible()
})

test('a group expense you paid comes off the bank', async ({ user: { page } }) => {
  await addBank(page, 'ICICI', '2000')
  await page.goBack()
  await page.goBack()
  await createGroup(page, 'Flat', ['Ravi'])
  await button(page, 'Add expense').click()
  await fillExpense(page, '2400', 'Groceries')
  await button(page, 'Paid with: not noted').click()
  await button(page, 'ICICI').click()
  await button(page, 'Add expense').click()
  await expect(seen(page, 'Groceries')).toBeVisible()
  await saved(page)
  await page.goBack()
  await openTab(page, 'Spending')
  // More than was in it: overdrawn, not refused.
  await expect(seen(page, '−₹400 in ICICI')).toBeVisible()
})
