import { addExpense, createGroup, expect, saved, test } from './fixtures'

// Settled history: on a friend's or a group's page, everything up to the
// last day nobody owed anything folds away under "Settled up on …".

test('a friend’s settled expenses and payments fold away, and open again', async ({
  user: { page },
}) => {
  await page.goto('/friends')
  await page.getByLabel('Name').fill('Sam Carter')
  await page.getByRole('button', { name: 'Add friend' }).click()
  await page.waitForURL(/\/friends\/[^/?]+$/)
  const main = page.getByRole('main')

  await addExpense(page, '40', 'Movie tickets')
  await main.getByRole('button', { name: 'Settle up' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Record payment' }).click()
  await expect(dialog).toBeHidden()

  // All square: the whole ledger is settled history.
  await expect(main.getByText('All settled up')).toBeVisible()
  await expect(main.getByRole('row', { name: /Movie tickets/ })).toBeHidden()

  // Something new is open; the settled part stays folded under it.
  await addExpense(page, '12', 'Coffee')
  await expect(main.getByRole('row', { name: /Coffee/ })).toBeVisible()
  await expect(main.getByRole('row', { name: /Movie tickets/ })).toBeHidden()
  await expect(main.getByText(/^Settled up on /).first()).toBeVisible()

  // Opened, it's there below a "Settled up" line, and the URL keeps it.
  await main.getByRole('button', { name: 'Show settled' }).click()
  await expect(main.getByRole('row', { name: /Movie tickets/ })).toBeVisible()
  await expect(main.getByRole('row', { name: /You paid Sam Carter|Sam Carter paid you/ })).toBeVisible()
  await expect(page).toHaveURL(/settled=show/)
  await page.reload()
  await expect(main.getByRole('row', { name: /Movie tickets/ })).toBeVisible()

  await main.getByRole('button', { name: 'Hide settled' }).click()
  await expect(main.getByRole('row', { name: /Movie tickets/ })).toBeHidden()
  await expect(page).not.toHaveURL(/settled=/)

  // A search looks through everything, settled or not.
  const searchBox = main.getByRole('searchbox', { name: 'Search expenses' })
  await searchBox.fill('movie')
  await searchBox.press('Enter')
  await expect(main.getByRole('row', { name: /Movie tickets/ })).toBeVisible()
})

test('a group folds its settled expenses and payments once everyone is square', async ({
  user: { page },
}) => {
  await createGroup(page, 'Goa trip', ['Bob'])
  const main = page.getByRole('main')
  await addExpense(page, '60', 'Taxi')

  await main.getByRole('button', { name: 'Record that Bob paid you' }).click()
  const pay = page.getByRole('dialog')
  await pay.getByRole('button', { name: 'Record payment' }).click()
  await expect(pay).toBeHidden()
  await saved(page)

  await expect(main.getByText('All settled up')).toBeVisible()
  await expect(main.getByRole('row', { name: /Taxi/ })).toBeHidden()
  // Recent payments folds the payment that squared it.
  const showPayments = main.getByRole('button', { name: 'Show 1 settled payment' })
  await expect(showPayments).toBeVisible()
  const paid = main.getByRole('listitem').filter({ hasText: 'Bob paid you' })
  await expect(paid).toHaveCount(0)
  await showPayments.click()
  await expect(paid).toBeVisible()

  await main.getByRole('button', { name: 'Show settled' }).click()
  await expect(main.getByRole('row', { name: /Taxi/ })).toBeVisible()
})
