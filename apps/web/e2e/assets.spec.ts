import type { Page } from '@playwright/test'

import { expect, otherUser, test } from './fixtures'

// Assets: add what you own by kind, keep its value up to date, and see the
// total, what it's gained and its history.

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('settlr:preferences', JSON.stringify({ defaultCurrency: 'INR' }))
  })
})

const main = (page: Page) => page.getByRole('main')
const dialog = (page: Page) => page.getByRole('dialog')
const stat = (page: Page, name: string) => main(page).getByRole('region', { name, exact: true })

/** Opens "Add asset" on the Assets page at the form for `kind`. */
async function startAdding(page: Page, kind: RegExp) {
  await main(page).getByRole('button', { name: 'Add asset' }).first().click()
  await dialog(page).getByRole('button', { name: kind }).click()
}

async function submit(page: Page, name = 'Add asset') {
  await dialog(page).getByRole('button', { name, exact: true }).click()
  await expect(dialog(page)).toBeHidden()
}

/** Submits expecting the form to refuse with `message`. */
async function refused(page: Page, message: string) {
  await dialog(page).getByRole('button', { name: 'Add asset', exact: true }).click()
  await expect(dialog(page).getByRole('alert')).toContainText(message)
}

/** Picks the 1st of `month` in `year` (or this year) in the date field `label`. */
async function pickDate(page: Page, label: string, month: string, year: number) {
  await dialog(page).getByLabel(label).click()
  const calendar = page.locator('[data-slot="calendar"]')
  await calendar.getByRole('combobox', { name: 'Choose the Year' }).selectOption(String(year))
  await calendar.getByRole('combobox', { name: 'Choose the Month' }).selectOption({ label: month })
  await calendar.getByRole('button', { name: new RegExp(`${month}\\w* 1st, ${year}`) }).click()
  await expect(calendar).toBeHidden()
}

test('add assets, update their values together, and see the total and gain', async ({
  user: { page },
}) => {
  await page.goto('/assets')
  await expect(main(page).getByText('Nothing here yet')).toBeVisible()

  // Gold: what it's worth and what it cost.
  await startAdding(page, /Gold & silver/)
  await dialog(page).getByLabel('Name').fill('Gold coins')
  await refused(page, 'Enter what it’s worth')
  await dialog(page).getByLabel('What it’s worth now').fill('1,20,000')
  await dialog(page).getByLabel('What you put in').fill('1,00,000')
  await submit(page)
  const gold = main(page).getByRole('row', { name: /Gold coins/ })
  await expect(gold).toContainText('1,20,000.00')
  await expect(gold).toContainText('+₹20,000.00')

  // A fund by units and price, which shows what that comes to.
  await startAdding(page, /Mutual fund/)
  await dialog(page).getByLabel('Name').fill('Index fund')
  await dialog(page).getByRole('tab', { name: 'Units × price' }).click()
  await dialog(page).getByLabel('How many').fill('100.5')
  await dialog(page).getByLabel('Price of one unit').fill('200')
  await expect(dialog(page).getByText('Worth')).toContainText('₹20,100.00')
  await submit(page)

  // Bank accounts count too, without being added again.
  await page.goto('/banks')
  await main(page).getByRole('button', { name: 'Add bank' }).first().click()
  await dialog(page).getByLabel('Bank name').fill('HDFC')
  await dialog(page).getByLabel('Balance now').fill('10000')
  await dialog(page).getByRole('button', { name: 'Add bank' }).click()
  await page.waitForURL(/\/banks\/[^/?]+$/)
  await page.goto('/assets')
  await expect(stat(page, 'Total')).toContainText('₹1,50,100.00')
  await expect(stat(page, 'Total')).toContainText('2 assets and 1 bank account')
  await expect(stat(page, 'Put in')).toContainText('Known for 1 of 2 assets')
  await expect(stat(page, 'Gain')).toContainText('+₹20,000.00')
  await expect(stat(page, 'Gain')).toContainText('+20%')
  await expect(stat(page, 'Where it is')).toContainText('Bank accounts')
  await expect(stat(page, 'Where it is')).toContainText('80%')
  await expect(main(page).getByRole('link', { name: 'HDFC' })).toBeVisible()

  // Update values: everything in one go, only what changed.
  await main(page).getByRole('button', { name: 'Update values' }).click()
  await expect(dialog(page).getByRole('button', { name: 'Save values' })).toBeDisabled()
  await dialog(page).getByLabel(/Gold coins/).fill('90000')
  await dialog(page).getByLabel(/Index fund/).fill('210.5')
  await expect(dialog(page).getByText('2 changed')).toBeVisible()
  await submit(page, 'Save values')
  await expect(gold).toContainText('−₹10,000.00')
  await expect(main(page).getByRole('row', { name: /Index fund/ })).toContainText('₹21,155.25')
  await expect(stat(page, 'Total')).toContainText('₹1,21,155.25')
  await expect(stat(page, 'Gain')).toContainText('−₹10,000.00')
})

test('a fixed deposit grows by itself', async ({ user: { page } }) => {
  const year = new Date().getUTCFullYear()
  await page.goto('/assets')
  await startAdding(page, /Fixed deposit/)
  await dialog(page).getByLabel('Name').fill('SBI FD')
  await dialog(page).getByLabel('Amount deposited').fill('100000')
  await refused(page, 'when it started')
  await pickDate(page, 'Started on', 'Jan', year - 2)
  await dialog(page).getByLabel('Interest rate').fill('8')
  await pickDate(page, 'Matures on', 'Jan', year - 1)
  await submit(page)

  // One year at 2% a quarter (give or take a leap day), then it stops.
  const row = main(page).getByRole('row', { name: /SBI FD/ })
  await expect(row).toContainText(/₹1,08,2\d\d\.\d\d/)
  await expect(stat(page, 'Maturing')).toContainText('matured Jan 1')
  await expect(stat(page, 'Value over time').getByRole('img')).toBeVisible()
  await row.getByRole('link', { name: 'SBI FD' }).click()
  await page.waitForURL(/\/assets\/[^/]+$/)
  await expect(stat(page, 'Interest')).toContainText('8%')
  await expect(stat(page, 'Interest')).toContainText('Matured')
  await expect(stat(page, 'History')).toContainText('Started')

  // The chart reads out a point under the arrow keys.
  const chart = stat(page, 'Value over time').getByRole('img')
  await chart.focus()
  await page.keyboard.press('ArrowLeft')
  await expect(chart).toContainText('₹1,08,2')
})

test('an asset’s page: past values, money in and out, selling and deleting', async ({
  user: { page },
}) => {
  const year = new Date().getUTCFullYear()
  await page.goto('/assets')
  await startAdding(page, /Retirement/)
  await dialog(page).getByLabel('Name').fill('PPF')
  await dialog(page).getByLabel('What it’s worth now').fill('50000')
  await dialog(page).getByLabel('What you put in').fill('40000')
  await dialog(page).getByRole('button', { name: 'More details' }).click()
  await dialog(page).getByLabel('Held at').fill('SBI')
  await dialog(page).getByLabel('Note').fill('Nominee: Mum')
  await submit(page)
  await main(page).getByRole('link', { name: 'PPF' }).click()
  await page.waitForURL(/\/assets\/[^/]+$/)
  await expect(stat(page, 'Worth')).toContainText('₹50,000.00')
  await expect(stat(page, 'Details')).toContainText('Nominee: Mum')
  await expect(stat(page, 'Value over time')).toContainText('starts with its second value')

  // A value from the past fills in the history and leaves today's alone.
  const history = stat(page, 'History')
  await main(page).getByRole('button', { name: 'Update value' }).click()
  await dialog(page).getByLabel('Worth').fill('30000')
  await pickDate(page, 'On', 'Jan', year - 1)
  await submit(page, 'Save value')
  await expect(history).toContainText('₹30,000.00')
  await expect(history).toContainText('+₹20,000.00')
  await expect(stat(page, 'Worth')).toContainText('₹50,000.00')
  await expect(stat(page, 'Value over time').getByRole('img')).toBeVisible()
  await history.getByRole('button', { name: /Delete the value on/ }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click()
  await expect(history).not.toContainText('₹30,000.00')

  // Money put in isn't a gain.
  await main(page).getByRole('button', { name: 'Add or withdraw' }).click()
  await dialog(page).getByLabel('Amount').fill('5000')
  await submit(page, 'Save')
  await expect(stat(page, 'Worth')).toContainText('₹55,000.00')
  await expect(stat(page, 'Put in')).toContainText('₹45,000.00')
  await expect(stat(page, 'Gain')).toContainText('+₹10,000.00')
  await main(page).getByRole('button', { name: 'Add or withdraw' }).click()
  await dialog(page).getByRole('tab', { name: 'Took out' }).click()
  await dialog(page).getByLabel('Amount').fill('55000')
  await dialog(page).getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog(page).getByRole('alert')).toContainText('Mark it as sold instead')
  await page.keyboard.press('Escape')

  await main(page).getByRole('button', { name: 'Edit' }).click()
  await dialog(page).getByLabel('Name').fill('PPF account')
  await submit(page, 'Save')
  await expect(main(page).getByRole('heading', { level: 1 })).toHaveText('PPF account')

  // Sold: out of the total, kept in its own list; and back again.
  await main(page).getByRole('button', { name: 'Mark as sold' }).click()
  await dialog(page).getByLabel('What you got').fill('60000')
  await submit(page, 'Mark as sold')
  await expect(stat(page, 'Sold for')).toContainText('₹60,000.00')
  await expect(stat(page, 'Gain')).toContainText('+₹15,000.00')
  await page.goto('/assets')
  await expect(stat(page, 'Total')).toContainText('₹0.00')
  await expect(main(page).getByText('Nothing you still own')).toBeVisible()
  await main(page).getByRole('link', { name: 'PPF account' }).click()
  await main(page).getByRole('button', { name: 'Undo sale' }).click()
  await expect(stat(page, 'Worth')).toContainText('₹55,000.00')

  await main(page).getByRole('button', { name: 'Delete asset' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click()
  await page.waitForURL(/\/assets$/)
  await expect(main(page).getByText('Nothing here yet')).toBeVisible()
})

test('someone else’s asset page is not found', async ({ user: { page }, browser }) => {
  await page.goto('/assets')
  await startAdding(page, /Cash/)
  await dialog(page).getByLabel('Name').fill('Secret stash')
  await dialog(page).getByLabel('What it’s worth now').fill('100')
  await submit(page)
  await main(page).getByRole('link', { name: 'Secret stash' }).click()
  await page.waitForURL(/\/assets\/[^/]+$/)
  const other = await otherUser(browser, 'Mallory')
  await other.page.goto(page.url())
  await expect(other.page.getByText('Not found', { exact: true })).toBeVisible()
  await expect(other.page.getByText('Secret stash')).toHaveCount(0)
  await other.close()
})
