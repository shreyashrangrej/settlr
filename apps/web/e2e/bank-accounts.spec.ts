import type { Page } from '@playwright/test'

import { createGroup, expect, otherUser, saved, test } from './fixtures'

// Bank accounts: add one with its balance, pay by UPI from it under "Paid
// with", and see its balance go down (and back up when that's undone).

test.beforeEach(async ({ page }) => {
  // Everything here is in rupees, as if picked in Settings.
  await page.addInitScript(() => {
    localStorage.setItem('settlr:preferences', JSON.stringify({ defaultCurrency: 'INR' }))
  })
})

/** Adds an account from the Bank accounts page, which opens its page. */
async function addBank(page: Page, name: string, balance: string, last4 = '') {
  const main = page.getByRole('main')
  await page.goto('/banks')
  await main.getByRole('button', { name: 'Add bank' }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Bank name').fill(name)
  await dialog.getByLabel('Last 4 digits').fill(last4)
  await dialog.getByLabel('Balance now').fill(balance)
  await dialog.getByRole('button', { name: 'Add bank' }).click()
  await page.waitForURL(/\/banks\/[^/?]+$/)
  await expect(main.getByRole('heading', { level: 1 })).toContainText(name)
  return page.url()
}

const balance = (page: Page) => page.getByRole('main').getByRole('region', { name: 'Balance' })

/** Picks `option` under "Paid with" in the open dialog. */
async function payWith(page: Page, option: RegExp | string) {
  await page.getByRole('dialog').getByRole('button', { name: 'Paid with' }).click()
  await page.getByRole('menuitemradio', { name: option }).click()
  await expect(page.getByRole('menu')).toBeHidden()
}

test('what you pay by UPI from a bank comes off its balance', async ({ user: { page } }) => {
  const main = page.getByRole('main')
  const dialog = page.getByRole('dialog')
  const paidWith = dialog.getByRole('button', { name: 'Paid with' })

  await page.goto('/banks')
  await expect(main.getByText('No bank accounts yet')).toBeVisible()
  await addBank(page, 'SBI', '500')
  const hdfc = await addBank(page, 'HDFC', '10,000', '1234')
  await expect(balance(page)).toContainText('10,000.00')
  await expect(main.getByText('Nothing paid from it yet')).toBeVisible()

  // From the bank's page, an expense starts paid from it.
  await main.getByRole('button', { name: 'Add expense' }).click()
  await expect(paidWith).toContainText('HDFC ··1234')
  await dialog.getByLabel('Amount').fill('1500')
  await dialog.getByLabel('Description').fill('Fuel')
  await dialog.getByRole('button', { name: 'Add expense' }).click()
  await expect(dialog).toBeHidden()
  await expect(main.getByRole('row', { name: /Fuel/ })).toContainText('1,500.00')
  await expect(balance(page)).toContainText('8,500.00')

  // Anywhere else it's picked under "Paid with", where each shows its balance.
  await page.goto('/personal')
  await main.getByRole('button', { name: 'Add expense' }).click()
  await dialog.getByLabel('Amount').fill('800')
  await dialog.getByLabel('Description').fill('Groceries')
  await paidWith.click()
  await expect(page.getByRole('menuitemradio', { name: /HDFC/ })).toContainText('8,500.00')
  await page.getByRole('menuitemradio', { name: /SBI/ }).click()
  await expect(paidWith).toContainText('SBI')
  await dialog.getByRole('button', { name: 'Add expense' }).click()
  await expect(dialog).toBeHidden()
  await saved(page)
  const row = main.getByRole('row', { name: /Groceries/ })
  await expect(row.getByRole('img', { name: 'Paid with UPI' })).toBeVisible()

  // SBI only had 500, so it's overdrawn; the total is what's left overall.
  await page.goto('/banks')
  await expect(main.getByRole('link', { name: /^SBI/ })).toContainText('overdrawn')
  await expect(main.getByRole('link', { name: /^SBI/ })).toContainText('300.00')
  await expect(main.getByRole('region', { name: 'Total balance' })).toContainText('8,200.00')

  // It was HDFC after all: the edit starts from SBI, and moves it.
  await page.goto('/personal')
  await row.getByRole('button', { name: 'Options for Groceries' }).click()
  await page.getByRole('menuitem', { name: 'Edit' }).click()
  await expect(paidWith).toContainText('SBI')
  await payWith(page, /HDFC/)
  await dialog.getByRole('button', { name: 'Save changes' }).click()
  await expect(dialog).toBeHidden()
  await page.goto(hdfc)
  await expect(balance(page)).toContainText('7,700.00')

  // Deleting it puts the money back.
  await page.goto('/personal')
  await row.getByRole('button', { name: 'Options for Groceries' }).click()
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click()
  await expect(row).toHaveCount(0)
  await page.goto(hdfc)
  await expect(balance(page)).toContainText('8,500.00')

  // Money came in: the balance is set by hand.
  await main.getByRole('button', { name: 'Edit balance' }).click()
  await dialog.getByLabel('Balance').fill('20000')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toBeHidden()
  await expect(balance(page)).toContainText('20,000.00')

  // Removing the account keeps what was paid from it, as UPI.
  await main.getByRole('button', { name: 'Remove bank account' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click()
  await page.waitForURL(/\/banks$/)
  await expect(main.getByRole('link', { name: /^SBI/ })).toBeVisible()
  await expect(main.getByRole('link', { name: /^HDFC/ })).toHaveCount(0)
  await page.goto('/personal')
  await expect(
    main.getByRole('row', { name: /Fuel/ }).getByRole('img', { name: 'Paid with UPI' }),
  ).toBeVisible()
})

test('group expenses and settling up come off the bank too', async ({ user: { page } }) => {
  const main = page.getByRole('main')
  const dialog = page.getByRole('dialog')
  const hdfc = await addBank(page, 'HDFC', '10000')

  // The whole amount leaves the account, not your share.
  await createGroup(page, 'Goa', ['Bob'])
  const group = page.url()
  await main.getByRole('button', { name: 'Add expense' }).click()
  await dialog.getByLabel('Amount').fill('800')
  await dialog.getByLabel('Description').fill('Hotel')
  await payWith(page, /HDFC/)
  await dialog.getByRole('button', { name: 'Add expense' }).click()
  await expect(dialog).toBeHidden()
  await saved(page)

  // Bob's payment to you isn't from your bank, so none is offered; yours to
  // him can be.
  await main.getByRole('button', { name: 'Record that Bob paid you' }).click()
  await dialog.getByRole('button', { name: 'Paid with' }).click()
  await expect(page.getByRole('menuitemradio', { name: 'UPI' })).toBeVisible()
  await expect(page.getByRole('menuitemradio', { name: /HDFC/ })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await dialog.getByLabel('Paid by').click()
  await page.getByRole('option', { name: 'You' }).click()
  await dialog.getByLabel('Paid to').click()
  await page.getByRole('option', { name: 'Bob' }).click()
  await dialog.getByLabel('Amount').fill('250')
  await payWith(page, /HDFC/)
  await dialog.getByRole('button', { name: 'Record payment' }).click()
  await expect(dialog).toBeHidden()

  await page.goto(hdfc)
  await expect(balance(page)).toContainText('8,950.00')
  await expect(main.getByRole('row', { name: /Hotel/ })).toContainText('800.00')
  await expect(main.getByRole('row', { name: /You paid Bob/ })).toContainText('250.00')
  await main.getByRole('link', { name: 'Hotel' }).click()
  await page.waitForURL(group)
})

test('someone else’s bank account page is not found', async ({ user: { page }, browser }) => {
  const url = await addBank(page, 'Private', '100')
  const other = await otherUser(browser, 'Mallory')
  await other.page.goto(url)
  await expect(other.page.getByText('Not found', { exact: true })).toBeVisible()
  await expect(other.page.getByText('Private')).toHaveCount(0)
  await other.close()
})
