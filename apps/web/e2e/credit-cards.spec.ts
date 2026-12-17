import { billingCycle } from '../../../packages/shared/src/cards'
import { formatDate } from '../../../packages/shared/src/format'
import { createGroup, expect, otherUser, test } from './fixtures'

// Credit cards: add one with the day its bill is generated, pay expenses
// with it from the "Paid with" chip, and see its next bill add up.

test('expenses paid with a card add up to its next bill', async ({ user: { page } }) => {
  const main = page.getByRole('main')

  // Add a card from the empty Credit cards page; it opens the card's page.
  await page.goto('/cards')
  await expect(main.getByRole('heading', { name: 'Credit cards', level: 1 })).toBeVisible()
  await expect(main.getByText('No credit cards yet')).toBeVisible()
  await main.getByRole('button', { name: 'Add card' }).first().click()
  let dialog = page.getByRole('dialog')
  await dialog.getByLabel('Card name').fill('Regalia')
  await dialog.getByLabel('Last 4 digits').fill('4242')
  await dialog.getByLabel('Bill generated on').click()
  await page.getByRole('option', { name: '15th' }).click()
  await dialog.getByLabel('Payment due on').click()
  await page.getByRole('option', { name: '5th', exact: true }).click()
  await dialog.getByLabel('Currency').click()
  await page.getByRole('option', { name: 'INR' }).click()
  await dialog.getByLabel('Credit limit (optional)').fill('10000')
  await dialog.getByRole('button', { name: 'Add card' }).click()
  await page.waitForURL(/\/cards\/[^/?]+$/)
  const cardUrl = page.url()
  await expect(main.getByRole('heading', { name: 'Regalia ··4242', level: 1 })).toBeVisible()
  await expect(main.getByText('Bill generated on the 15th, due on the 5th')).toBeVisible()
  await expect(main.getByText('Nothing on this bill')).toBeVisible()

  // An expense added from the card's page is paid with it.
  await main.getByRole('button', { name: 'Add expense' }).click()
  dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('button', { name: 'Paid with' })).toContainText('Regalia ··4242')
  await dialog.getByLabel('Amount').fill('1500')
  await dialog.getByLabel('Description').fill('Fuel')
  await dialog.getByRole('button', { name: 'Add expense' }).click()
  await expect(dialog).toBeHidden()
  await expect(main.getByRole('row', { name: /Fuel/ })).toBeVisible()
  const nextBill = main.getByRole('region', { name: 'Next bill so far' })
  await expect(nextBill).toContainText('1,500.00')
  await expect(main.getByRole('region', { name: 'Of the limit' })).toContainText('15%')

  // A group expense you paid, put on the card from "Paid with": the whole
  // amount is on the bill, not your share.
  await createGroup(page, 'Goa', ['Bob'])
  await main.getByRole('button', { name: 'Add expense' }).click()
  dialog = page.getByRole('dialog')
  await dialog.getByLabel('Amount').fill('800')
  await dialog.getByLabel('Description').fill('Hotel')
  await dialog.getByRole('button', { name: 'Paid with' }).click()
  await page.getByRole('menuitemradio', { name: 'Regalia ··4242' }).click()
  await expect(dialog.getByRole('button', { name: 'Paid with' })).toContainText('Regalia ··4242')
  await dialog.getByRole('button', { name: 'Add expense' }).click()
  await expect(dialog).toBeHidden()
  // The row says it was paid by credit card.
  await expect(
    main.getByRole('row', { name: /Hotel/ }).getByRole('img', { name: 'Paid with credit card' }),
  ).toBeVisible()

  // Both are on the card's bill.
  await page.goto(cardUrl)
  await expect(main.getByRole('row', { name: /Hotel/ })).toBeVisible()
  await expect(main.getByRole('row', { name: /Fuel/ })).toBeVisible()
  await expect(nextBill).toContainText('1,500.00')
  await expect(nextBill).toContainText('800.00')

  // A repeating expense doesn't go on a card, and the dialog says so.
  await main.getByRole('button', { name: 'Add expense' }).click()
  dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('button', { name: 'Paid with' })).toContainText('Regalia ··4242')
  await dialog.getByRole('button', { name: /^Repeat/ }).click()
  await page.getByRole('menuitemradio', { name: 'Every month' }).click()
  await expect(dialog.getByText('aren’t added to a credit card’s bill')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Paid with' })).not.toContainText('Regalia')

  // The oldest bill there is: no going further back.
  await page.goto(`${cardUrl}?bill=-36`)
  await expect(main.getByRole('button', { name: 'Previous bill' })).toBeDisabled()
  await expect(main.getByRole('link', { name: 'Next bill' })).toBeVisible()

  // The list shows the card with its next bill so far.
  await page.goto('/cards')
  const tile = main.getByRole('link', { name: 'Regalia' })
  await expect(tile).toContainText('Next bill so far')
  await expect(tile).toContainText('··4242')

  // Paid in cash after all: it comes off the card.
  await page.goto('/personal')
  const fuel = main.getByRole('row', { name: /Fuel/ })
  await expect(fuel.getByRole('img', { name: 'Paid with credit card' })).toBeVisible()
  await fuel.getByRole('button', { name: 'Options for Fuel' }).click()
  await page.getByRole('menuitem', { name: 'Edit' }).click()
  dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('button', { name: 'Paid with' })).toContainText('Regalia ··4242')
  await dialog.getByRole('button', { name: 'Paid with' }).click()
  await page.getByRole('menuitemradio', { name: 'Cash' }).click()
  await dialog.getByRole('button', { name: 'Save changes' }).click()
  await expect(dialog).toBeHidden()
  await page.goto(cardUrl)
  await expect(main.getByRole('row', { name: /Hotel/ })).toBeVisible()
  await expect(main.getByRole('row', { name: /Fuel/ })).toHaveCount(0)
  await expect(nextBill).not.toContainText('1,500.00')

  // The last bill (before this cycle) is empty, and the link back returns.
  await main.getByRole('link', { name: 'Previous bill' }).click()
  await expect(page).toHaveURL(/\?bill=-1$/)
  await expect(main.getByText('Nothing on this bill')).toBeVisible()
  await expect(main.getByRole('navigation', { name: 'Bill' })).toContainText('Last bill')

  // Removing the card takes it away; its expenses stay.
  await main.getByRole('button', { name: 'Remove card' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click()
  await page.waitForURL(/\/cards$/)
  await expect(main.getByText('No credit cards yet')).toBeVisible()
})

// A zone where it's another day than in UTC (which the server uses) now:
// ahead of it in the UTC afternoon, behind it in the morning.
const ahead = new Date().getUTCHours() >= 12
test.describe('where it’s another day than in UTC', () => {
  test.use({ timezoneId: ahead ? 'Pacific/Kiritimati' : 'Etc/GMT+12' })

  test('the next bill goes by the viewer’s date', async ({ user: { page } }) => {
    const main = page.getByRole('main')
    const shift = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString().slice(0, 10)
    const utc = shift(0)
    const local = shift(ahead ? 14 : -12)
    // Billed on the earlier of the two days, they're in different bills.
    const card = { statementDay: Number((utc < local ? utc : local).slice(8)), dueDay: 20 }
    expect(billingCycle(local, card)).not.toEqual(billingCycle(utc, card))

    await page.goto('/cards')
    await main.getByRole('button', { name: 'Add card' }).first().click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Card name').fill('Travel')
    await dialog.getByLabel('Bill generated on').click()
    await page.getByRole('option', { name: new RegExp(`^${card.statementDay}(st|nd|rd|th)$`) }).click()
    await dialog.getByRole('button', { name: 'Add card' }).click()
    await page.waitForURL(/\/cards\/[^/?]+$/)
    await page.reload()
    await expect(main.getByRole('region', { name: 'Generates on' })).toContainText(
      formatDate(billingCycle(local, card).end),
    )
  })
})

test('someone else’s card page is not found', async ({ user: { page }, browser }) => {
  const main = page.getByRole('main')
  await page.goto('/cards')
  await main.getByRole('button', { name: 'Add card' }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Card name').fill('Private')
  await dialog.getByRole('button', { name: 'Add card' }).click()
  await page.waitForURL(/\/cards\/[^/?]+$/)
  const url = page.url()

  const other = await otherUser(browser, 'Mallory')
  await other.page.goto(url)
  await expect(other.page.getByText('Not found', { exact: true })).toBeVisible()
  await expect(other.page.getByText('Private')).toHaveCount(0)
  await other.close()
})
