import { addExpense, createGroup, expect, test } from './fixtures'

// The budget page counts your share of an expense in its month, whoever
// paid; open balances (what you still owe and what's owed to you) are shown
// beside it, in "Not settled yet" and under the source they came from.
test('the budget shows what you owe and what you’re owed', async ({ user: { page } }) => {
  const main = page.getByRole('main')
  const notSettled = main.getByRole('region', { name: 'Not settled yet' })

  await page.goto('/budget')
  await expect(notSettled.getByText('All settled up')).toBeVisible()

  // Bob pays 30 for the two of us: my 15 is spending, and still owed to Bob.
  await createGroup(page, 'Flat 4B', ['Bob'])
  const groupUrl = new URL(page.url()).pathname
  const dialog = page.getByRole('dialog')
  await main.getByRole('button', { name: 'Add expense' }).click()
  await dialog.getByLabel('Amount').fill('30')
  await dialog.getByLabel('Description').fill('Groceries')
  await dialog.getByRole('button', { name: 'Paid by' }).click()
  await page.getByRole('menuitemradio', { name: /Bob/ }).click()
  await dialog.getByRole('button', { name: 'Add expense' }).click()
  await expect(dialog).toBeHidden()

  // I pay 40 with Sam: my 20 is spending, and Sam owes me the other 20.
  await page.goto('/friends')
  await page.getByLabel('Name').fill('Sam Carter')
  await page.getByRole('button', { name: 'Add friend' }).click()
  await page.waitForURL(/\/friends\/[^/?]+$/)
  await addExpense(page, '40', 'Dinner')

  await page.goto('/budget')
  await expect(main.getByRole('region', { name: /^Spent in / })).toContainText('$35.00')
  const inGroups = main.getByRole('region', { name: 'In groups' })
  await expect(inGroups).toContainText('15.00')
  await expect(inGroups.getByText('$15.00 to pay', { exact: true })).toBeVisible()
  await expect(notSettled).toContainText('you owe $15.00 and you’re owed $20.00')
  const row = notSettled.getByRole('row', { name: /Flat 4B/ })
  await expect(row).toContainText('−$15.00you owe')
  await expect(row.getByRole('link', { name: 'Settle $15.00 with Flat 4B' })).toHaveAttribute(
    'href',
    `${groupUrl}#settle-up`,
  )
  const withFriends = main.getByRole('region', { name: 'With friends' })
  await expect(withFriends.getByText('$20.00 to get back', { exact: true })).toBeVisible()
  await expect(withFriends).not.toContainText('to pay')
  // Sam owes me: it's listed, after what I owe, with nothing to settle.
  const sam = notSettled.getByRole('row', { name: /Sam Carter/ })
  await expect(sam).toContainText('+$20.00owes you')
  await expect(sam.getByRole('link', { name: /^Settle/ })).toHaveCount(0)
  await expect(notSettled.getByRole('row').nth(1)).toContainText('Flat 4B')
})
