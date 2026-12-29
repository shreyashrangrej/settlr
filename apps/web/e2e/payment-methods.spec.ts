import { addExpense, createGroup, expect, test } from './fixtures'

// How an expense or a settle-up payment was paid: cash, UPI or a credit
// card, picked from the "Paid with" chip and shown beside each row.

test('a personal expense records how it was paid, and an edit changes it', async ({
  user: { page },
}) => {
  await page.goto('/personal')
  const main = page.getByRole('main')
  await main.getByRole('button', { name: 'Add expense' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Amount').fill('250')
  await dialog.getByLabel('Description').fill('Groceries')
  await dialog.getByRole('button', { name: 'Paid with' }).click()
  await page.getByRole('menuitemradio', { name: 'UPI' }).click()
  await expect(dialog.getByRole('button', { name: 'Paid with' })).toContainText('UPI')
  await dialog.getByRole('button', { name: 'Add expense' }).click()
  await expect(dialog).toBeHidden()

  const row = main.getByRole('row', { name: /Groceries/ })
  await expect(row.getByRole('img', { name: 'Paid with UPI' })).toBeVisible()

  // Editing starts from it, and can change it.
  await row.getByRole('button', { name: 'Options for Groceries' }).click()
  await page.getByRole('menuitem', { name: 'Edit' }).click()
  const edit = page.getByRole('dialog')
  await expect(edit.getByRole('button', { name: 'Paid with' })).toContainText('UPI')
  await edit.getByRole('button', { name: 'Paid with' }).click()
  await page.getByRole('menuitemradio', { name: 'Credit card' }).click()
  await edit.getByRole('button', { name: 'Save changes' }).click()
  await expect(edit).toBeHidden()
  await expect(row.getByRole('img', { name: 'Paid with credit card' })).toBeVisible()
  await expect(row.getByRole('img', { name: 'Paid with UPI' })).toBeHidden()

  // "Not noted" clears it.
  await row.getByRole('button', { name: 'Options for Groceries' }).click()
  await page.getByRole('menuitem', { name: 'Edit' }).click()
  await edit.getByRole('button', { name: 'Paid with' }).click()
  await page.getByRole('menuitemradio', { name: 'Not noted' }).click()
  await edit.getByRole('button', { name: 'Save changes' }).click()
  await expect(edit).toBeHidden()
  await expect(row.getByRole('img', { name: /^Paid with/ })).toHaveCount(0)
})

test('settling up with a friend in cash shows on the payment', async ({ user: { page } }) => {
  await page.goto('/friends')
  await page.getByLabel('Name').fill('Sam Carter')
  await page.getByRole('button', { name: 'Add friend' }).click()
  await page.waitForURL(/\/friends\/[^/?]+$/)
  const main = page.getByRole('main')
  await addExpense(page, '40', 'Movie tickets')

  await main.getByRole('button', { name: 'Settle up' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByLabel('Amount')).toHaveValue('20.00')
  await dialog.getByRole('button', { name: 'Paid with' }).click()
  await page.getByRole('menuitemradio', { name: 'Cash' }).click()
  await dialog.getByRole('button', { name: 'Record payment' }).click()
  await expect(dialog).toBeHidden()

  // That squared it, so the ledger is folded away as settled history.
  await main.getByRole('button', { name: 'Show settled' }).click()
  await expect(main.getByRole('img', { name: 'Paid with cash' })).toBeVisible()
  // The expense itself had none noted.
  await expect(
    main.getByRole('row', { name: /Movie tickets/ }).getByRole('img', { name: /^Paid with/ }),
  ).toHaveCount(0)
})

test('a group expense and a group payment each keep their own method', async ({
  user: { page },
}) => {
  await createGroup(page, 'Goa trip', ['Bob'])
  const main = page.getByRole('main')

  await main.getByRole('button', { name: 'Add expense' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Amount').fill('60')
  await dialog.getByLabel('Description').fill('Taxi')
  await dialog.getByRole('button', { name: 'Paid with' }).click()
  await page.getByRole('menuitemradio', { name: 'Credit card' }).click()
  await dialog.getByRole('button', { name: 'Add expense' }).click()
  await expect(dialog).toBeHidden()
  await expect(
    main.getByRole('row', { name: /Taxi/ }).getByRole('img', { name: 'Paid with credit card' }),
  ).toBeVisible()

  await main.getByRole('button', { name: 'Record that Bob paid you' }).click()
  const pay = page.getByRole('dialog')
  await expect(pay.getByLabel('Amount')).toHaveValue('30.00')
  await pay.getByRole('button', { name: 'Paid with' }).click()
  await page.getByRole('menuitemradio', { name: 'UPI' }).click()
  // Picking closes the menu, so it doesn't cover the form's button.
  await expect(page.getByRole('menu')).toBeHidden()
  await pay.getByRole('button', { name: 'Record payment' }).click()
  await expect(pay).toBeHidden()

  // Bob's payment squared the group, so it's folded away with the settled ones.
  await main.getByRole('button', { name: 'Show 1 settled payment' }).click()
  await expect(main.getByRole('img', { name: 'Paid with UPI' })).toBeVisible()
  // Bob paid his whole share, so he's settled up.
  await expect(main.getByRole('region', { name: 'Your balance' })).toContainText('Nobody owes you')
})
