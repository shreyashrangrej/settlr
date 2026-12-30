import { createGroup, expect, test } from './fixtures'
import { givePro } from './admin'

// Editing what repeats, from the Recurring page.

test('edit a personal repeating expense', async ({ user: { page, email } }) => {
  givePro(email)
  const main = page.getByRole('main')
  await page.goto('/recurring')
  await main.getByRole('button', { name: 'New personal repeat' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Description').fill('Netflix')
  await dialog.getByLabel('Amount').fill('649')
  await dialog.getByRole('button', { name: 'Set it up' }).click()
  await expect(dialog).toBeHidden()
  const row = main.getByRole('listitem').filter({ hasText: 'Netflix' })
  await expect(row).toContainText('Every month')

  // The form starts from what's saved.
  await row.getByRole('button', { name: 'Edit Netflix' }).click()
  await expect(dialog.getByLabel('Description')).toHaveValue('Netflix')
  await expect(dialog.getByLabel('Amount')).toHaveValue('649.00')
  await dialog.getByLabel('Amount').fill('')
  await dialog.getByRole('button', { name: 'Save changes' }).click()
  await expect(dialog.getByText('Enter an amount like 12.50')).toBeVisible()

  await dialog.getByLabel('Description').fill('Netflix Premium')
  await dialog.getByLabel('Amount').fill('799.50')
  await dialog.getByLabel('Repeats').click()
  await page.getByRole('option', { name: 'Every year' }).click()
  await dialog.getByRole('button', { name: 'Save changes' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByText('Recurring expense updated')).toBeVisible()
  await expect(row).toContainText('Netflix Premium')
  await expect(row).toContainText('799.50')
  await expect(row).toContainText('Every year')

  // It's saved, not just on screen; the one already added stays as it was.
  await page.reload()
  await expect(row).toContainText('799.50')
  await page.goto('/personal')
  await expect(main.getByRole('row', { name: /Netflix/ })).toContainText('649.00')
})

test('changing or clearing “Paid with” changes the tag on the expense it added', async ({ user: { page, email } }) => {
  givePro(email)
  const main = page.getByRole('main')
  const dialog = page.getByRole('dialog')
  const pick = async (method: string) => {
    await dialog.getByRole('button', { name: /^Paid with/ }).click()
    await page.getByRole('menuitemradio', { name: method }).click()
  }
  await page.goto('/recurring')
  await main.getByRole('button', { name: 'New personal repeat' }).click()
  await dialog.getByLabel('Description').fill('Claude Pro')
  await dialog.getByLabel('Amount').fill('1999')
  await pick('UPI')
  await dialog.getByRole('button', { name: 'Set it up' }).click()
  await expect(dialog).toBeHidden()
  const row = main.getByRole('row', { name: /Claude Pro/ })
  await page.goto('/personal')
  await expect(row.getByRole('img', { name: 'Paid with UPI' })).toBeVisible()

  await page.goto('/recurring')
  await main.getByRole('button', { name: 'Edit Claude Pro' }).click()
  await pick('Not noted')
  await dialog.getByRole('button', { name: 'Save changes' }).click()
  await expect(dialog).toBeHidden()
  await page.goto('/personal')
  await expect(row).toBeVisible()
  await expect(row.getByRole('img', { name: /Paid with/ })).toHaveCount(0)
})

test('edit who pays and shares a group’s repeating expense', async ({ user: { page, email } }) => {
  givePro(email)
  const main = page.getByRole('main')
  const dialog = page.getByRole('dialog')
  await createGroup(page, 'Flat', ['Bob', 'Cara'])
  await main.getByRole('button', { name: 'Add expense' }).click()
  await dialog.getByLabel('Amount').fill('900')
  await dialog.getByLabel('Description').fill('Rent')
  await dialog.getByRole('button', { name: /^Repeat/ }).click()
  await page.getByRole('menuitemradio', { name: 'Every month' }).click()
  await page.keyboard.press('Escape')
  await dialog.getByRole('button', { name: 'Add expense' }).click()
  await expect(dialog).toBeHidden()

  await page.goto('/recurring')
  const edit = main.getByRole('button', { name: 'Edit Rent' })
  await edit.click()
  // The group's currency is fixed.
  await expect(dialog.getByLabel('Currency')).toHaveCount(0)
  await expect(dialog.getByRole('checkbox', { name: 'Cara' })).toBeChecked()
  await dialog.getByRole('checkbox', { name: 'Cara' }).click()
  await dialog.getByLabel('Paid by').click()
  await page.getByRole('option', { name: 'Bob' }).click()
  await dialog.getByRole('button', { name: 'Save changes' }).click()
  await expect(dialog).toBeHidden()

  await edit.click()
  await expect(dialog.getByLabel('Paid by')).toContainText('Bob')
  await expect(dialog.getByRole('checkbox', { name: 'You' })).toBeChecked()
  await expect(dialog.getByRole('checkbox', { name: 'Cara' })).not.toBeChecked()
})
