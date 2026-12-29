import { givePro } from '../../web/e2e/admin'
import { actingAs, button, createGroup, expect, fillExpense, openTab, saved, seen, test, typeAmount } from './fixtures'

/** A tiny real PNG, for the receipt. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

test('sums on the keypad, tags, and finding by a tag in Spending', async ({ user: { page } }) => {
  await openTab(page, 'Spending')
  await button(page, 'Add expense').click()
  await typeAmount(page, '900')
  await button(page, 'Plus').click()
  await typeAmount(page, '50')
  await expect(page.getByLabel('Amount ₹950')).toBeVisible()
  await page.getByLabel('Description').fill('Fuel and snacks')

  await button(page, 'Add tags').click()
  await page.getByLabel('Add a tag').fill('goa-trip')
  await button(page, 'Add tag').click()
  // Typed but not added: Done keeps it.
  await page.getByLabel('Add a tag').fill('road')
  await button(page, 'Done').click()
  await expect(button(page, 'Tags: goa-trip, road')).toBeVisible()
  await button(page, 'Add expense').click()

  await expect(seen(page, 'Fuel and snacks')).toBeVisible()
  await saved(page)
  await seen(page, 'Fuel and snacks').click()
  await expect(seen(page, '₹950', true)).toBeVisible()
  await expect(seen(page, 'goa-trip', true)).toBeVisible()
  await expect(seen(page, 'road', true)).toBeVisible()
  await button(page, 'Back').click()

  // Another without the tag goes when the tag is picked.
  await button(page, 'Add expense').click()
  await fillExpense(page, '40', 'Parking ticket')
  await button(page, 'Add expense').click()
  await expect(seen(page, 'Parking ticket')).toBeVisible()
  await button(page, 'goa-trip').click()
  await expect(seen(page, 'Parking ticket')).toBeHidden()
  await expect(seen(page, 'Fuel and snacks')).toBeVisible()
})

test('repeating a bill is Pro: Free sees what it does, Pro adds and pauses one', async ({ user: { page, email } }) => {
  await button(page, 'Add expense').click()
  await fillExpense(page, '649', 'Netflix')
  await button(page, 'Repeat: never').click()
  await expect(page.getByRole('heading', { name: 'Repeat bills with Pro' })).toBeVisible()
  await button(page, 'See Settlr Pro').click()
  await expect(page.getByRole('heading', { name: 'Settlr Pro' })).toBeVisible()
  await expect(page.getByRole('radio', { name: /^Yearly/ })).toBeChecked()
  await page.getByRole('radio', { name: /^Monthly/ }).click()
  await expect(button(page, 'Continue with monthly')).toBeVisible()

  // The page follows the plan live.
  givePro(email)
  await expect(seen(page, 'You’re on Settlr Pro')).toBeVisible()
  await page.goBack()
  await button(page, 'Repeat: never').click()
  await button(page, 'Every month').click()
  await button(page, 'Done').click()
  await button(page, 'Add expense').click()
  await expect(seen(page, '“Netflix” repeats every month')).toBeVisible()

  await openTab(page, 'Spending')
  await button(page, 'Recurring').click()
  await expect(seen(page, 'Every month · Personal')).toBeVisible()
  await button(page, 'Pause Netflix').click()
  await expect(seen(page, 'Paused · Every month · Personal')).toBeVisible()
  await button(page, 'Resume Netflix').click()
  await expect(seen(page, 'Paused · Every month · Personal')).toBeHidden()

  // Tapping it opens it, as it's saved.
  await button(page, 'Edit Netflix').click()
  await expect(page.getByLabel('Amount ₹649')).toBeVisible()
  await expect(button(page, 'Add tags')).toHaveCount(0)
  await typeAmount(page, '.50')
  await page.getByLabel('Description').fill('Netflix Premium')
  await button(page, 'Repeat: every month').click()
  await expect(button(page, 'Doesn’t repeat')).toHaveCount(0)
  await button(page, 'Every year').click()
  await button(page, 'Done').click()
  await button(page, 'Paid with: not noted').click()
  await button(page, 'UPI').click()
  await button(page, 'Save changes').click()
  await expect(seen(page, 'Every year · Personal')).toBeVisible()
  await expect(seen(page, '₹649.50', true)).toBeVisible()
  await button(page, 'Edit Netflix Premium').click()
  await expect(button(page, 'Paid with: UPI')).toBeVisible()

  await button(page, 'Stop repeating').click()
  await page.getByRole('alert').getByRole('button', { name: 'Stop' }).click()
  await expect(seen(page, 'Nothing repeats yet')).toBeVisible()
})

test('editing who pays and shares a group’s repeating bill', async ({ user: { page, email }, request }) => {
  givePro(email)
  await createGroup(page, 'Flat', ['Priya', 'Dev'])
  const groupId = new URL(page.url()).pathname.split('/').pop()!
  const call = await actingAs(request, email)
  const id = await call('recurring:create', {
    kind: 'group', groupId, description: 'Rent', amountCents: 900_000, currency: 'INR', category: 'utilities',
    paidBy: 'm1', splitAmong: ['m1', 'm2', 'm3'], frequency: 'monthly', startDate: '2099-01-31',
  })
  await button(page, 'Back to groups').click()
  await openTab(page, 'Spending')
  await button(page, 'Recurring').click()
  await button(page, 'Edit Rent').click()
  await expect(button(page, 'Where it goes: Flat')).toBeVisible()
  await expect(page.getByLabel('Amount ₹9,000')).toBeVisible()
  await seen(page, 'Paid by you', true).click()
  await page.getByLabel('Paid by Priya', { exact: true }).click()
  await page.getByLabel('Dev, sharing', { exact: true }).click()
  await button(page, 'Done').click()
  await expect(seen(page, 'Paid by Priya', true)).toBeVisible()
  await button(page, 'Save changes').click()
  await expect(seen(page, 'Every month · Flat')).toBeVisible()
  await expect
    .poll(() => call('recurring:list', {}, 'query'))
    // The date wasn't touched, so it stays.
    .toEqual([expect.objectContaining({ id, paidBy: 'm2', splitAmong: ['m1', 'm2'], nextDate: '2099-01-31', frequency: 'monthly' })])
})

test('editing a repeating bill with a friend keeps who pays and the split', async ({ user: { page, email }, request }) => {
  givePro(email)
  const call = await actingAs(request, email)
  const friendId = await call('friends:create', { name: 'Sam' })
  await call('recurring:create', {
    kind: 'friend', friendId, description: 'Wi-Fi', amountCents: 80_000, currency: 'INR', category: 'utilities',
    paidBy: 'friend', split: 'full', frequency: 'monthly', startDate: '2099-01-31',
  })
  await openTab(page, 'Spending')
  await button(page, 'Recurring').click()
  await button(page, 'Edit Wi-Fi').click()
  await expect(seen(page, 'You owe Sam ₹800', true)).toBeVisible()
  await typeAmount(page, '.50')
  await button(page, 'Save changes').click()
  await expect(seen(page, '₹800.50', true)).toBeVisible()
  expect(await call('recurring:list', {}, 'query')).toEqual([
    expect.objectContaining({ amountCents: 80_050, paidBy: 'friend', split: 'full', nextDate: '2099-01-31' }),
  ])
})

test('a group expense paid in another currency', async ({ user: { page, email }, request }) => {
  await createGroup(page, 'Goa Trip', ['Priya'])
  const groupId = new URL(page.url()).pathname.split('/').pop()!
  await button(page, 'Add expense to Goa Trip').click()
  await fillExpense(page, '10', 'Airport coffee')
  await button(page, "Currency: INR, the group's").click()
  // Starts from what's on the keypad.
  await expect(page.getByLabel('Amount paid in USD')).toHaveValue('10')
  await page.getByLabel(/^1 USD in INR/).fill('90')
  await expect(seen(page, '₹900', true)).toBeVisible()
  await button(page, 'Use $10').click()
  await expect(button(page, 'Paid in USD')).toBeVisible()
  await button(page, 'Add expense').click()

  await expect(seen(page, 'You paid ₹900 · 2 people')).toBeVisible()
  await saved(page)
  await seen(page, 'Airport coffee').click()
  await expect(seen(page, 'Paid as $10 · 1 USD = 90 INR')).toBeVisible()

  const call = await actingAs(request, email)
  const { items } = (await call('groups:expenses', { groupId, q: '', category: 'all', paidBy: '', sort: 'date', order: 'desc', limit: 10 }, 'query')) as { items: Array<unknown> }
  expect(items).toEqual([expect.objectContaining({ amountCents: 90_000, original: { amountCents: 1_000, currency: 'USD', rate: 90 } })])

  // Back to the group's own currency.
  await button(page, 'Edit').click()
  await button(page, 'Paid in USD').click()
  await button(page, 'Pay in INR').click()
  await button(page, 'Save changes').click()
  await expect(seen(page, /^Paid as/)).toBeHidden()
})

test('who had what: a bill split line by line', async ({ user: { page } }) => {
  await createGroup(page, 'Goa Trip', ['Priya'])
  await button(page, 'Add expense to Goa Trip').click()
  await page.getByLabel('Description').fill('Lunch at the shack')
  await button(page, 'Equally · 2').click()
  await button(page, 'Split by item').click()

  await page.getByLabel('Line 1', { exact: true }).fill('Fish thali')
  await page.getByLabel('Price of line 1').fill('600')
  await page.getByRole('checkbox', { name: 'Priya had line 1' }).click()
  await button(page, 'Add a line').click()
  await page.getByLabel('Line 2', { exact: true }).fill('Prawn curry')
  await page.getByLabel('Price of line 2').fill('300')
  await page.getByRole('checkbox', { name: 'You had line 2' }).click()
  await page.getByLabel('Tax, tip and service').fill('90')
  await button(page, 'Use this split · ₹990').click()
  await button(page, 'Add expense').click()

  // 600 + 60 of the tax is yours, 300 + 30 Priya's.
  await expect(seen(page, 'You paid ₹990 · 2 people')).toBeVisible()
  await saved(page)
  await seen(page, 'Lunch at the shack').click()
  await expect(seen(page, '₹660', true)).toBeVisible()
  await expect(seen(page, '₹330', true)).toBeVisible()
})

test('a receipt photo attached to an expense, opened and removed', async ({ user: { page } }) => {
  await button(page, 'Add expense').click()
  await fillExpense(page, '320', 'Pharmacy')
  await button(page, 'Scan or attach a receipt').click()
  const chooser = page.waitForEvent('filechooser')
  await button(page, 'Choose a photo').click()
  await (await chooser).setFiles({ name: 'bill.png', mimeType: 'image/png', buffer: PNG })
  await expect(seen(page, 'Attached when you save')).toBeVisible()
  await page.mouse.click(200, 40)
  await expect(button(page, 'Receipt attached')).toBeVisible()
  await button(page, 'Add expense').click()

  await openTab(page, 'Spending')
  await saved(page)
  await seen(page, 'Pharmacy').click()
  await button(page, 'Open the receipt').click()
  await expect(page.getByRole('img', { name: 'Receipt for Pharmacy' })).toBeVisible()

  await button(page, 'Replace or remove').click()
  await expect(seen(page, 'On this expense')).toBeVisible()
  await button(page, 'Remove').click()
  await page.mouse.click(200, 40)
  await button(page, 'Save changes').click()
  await expect(seen(page, 'Expense updated')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Open the receipt' }).filter({ visible: true })).toHaveCount(0)
})

test('your own categories: made, used, renamed and deleted', async ({ user: { page, email } }) => {
  givePro(email)
  await openTab(page, 'Spending')
  await button(page, 'Add expense').click()
  await fillExpense(page, '850', 'Dog food')
  await button(page, 'Change category').click()
  await button(page, 'Your categories').click()
  await button(page, 'New category').click()
  await page.getByLabel('Category name').fill('Pets')
  await page.getByRole('radio', { name: 'teal' }).click()
  await page.getByRole('radio', { name: 'paw print' }).click()
  await button(page, 'Add category').click()
  await button(page, 'Edit Pets').click()
  await page.getByLabel('Category name').fill('Bruno')
  await button(page, 'Save category').click()
  await expect(button(page, 'Edit Bruno')).toBeVisible()
  await page.mouse.click(200, 40)

  await button(page, 'Change category').click()
  await seen(page, 'Bruno', true).click()
  await expect(button(page, 'Category: Bruno')).toBeVisible()
  await button(page, 'Add expense').click()
  await saved(page)
  await seen(page, 'Dog food').click()
  await expect(seen(page, 'Bruno', true)).toBeVisible()

  // Deleting it moves the expense to Other.
  await button(page, 'Edit').click()
  await button(page, 'Change category').click()
  await button(page, 'Your categories').click()
  await button(page, 'Delete Bruno').click()
  await page.getByRole('alert').getByRole('button', { name: 'Delete' }).click()
  await expect(seen(page, 'None of your own yet')).toBeVisible()
})
