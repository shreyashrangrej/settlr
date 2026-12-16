import { createGroup, expect, test } from './fixtures'

// The budget page counts your share of an expense in its month, whoever
// paid; what you haven't paid back yet is shown beside it, in "Not settled
// yet" and under the source it came from.
test('the budget shows what you still owe', async ({ user: { page } }) => {
  const main = page.getByRole('main')
  const notSettled = main.getByRole('region', { name: 'Not settled yet' })

  await page.goto('/budget')
  await expect(notSettled.getByText('Nothing to settle')).toBeVisible()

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

  await page.goto('/budget')
  const inGroups = main.getByRole('region', { name: 'In groups' })
  await expect(inGroups).toContainText('15.00')
  await expect(inGroups).toContainText('15.00 not settled')
  await expect(notSettled).toContainText('You owe $15.00 in all')
  const row = notSettled.getByRole('row', { name: /Flat 4B/ })
  await expect(row).toContainText('$15.00')
  await expect(row.getByRole('link', { name: 'Settle $15.00 with Flat 4B' })).toHaveAttribute(
    'href',
    `${groupUrl}#settle-up`,
  )
  // Nothing owed with friends, so no hint there.
  await expect(main.getByRole('region', { name: 'With friends' })).not.toContainText('not settled')
})
