import { createGroup, expect, test } from './fixtures'

// "Remembers what you usually do": typing a description you've used
// before offers it back, with who paid and the split from last time.
test('a group expense is suggested again with who paid', async ({ user }) => {
  const { page } = user
  await createGroup(page, 'Flat 4B', ['Bob'])
  const main = page.getByRole('main')
  const dialog = page.getByRole('dialog')

  await main.getByRole('button', { name: 'Add expense' }).click()
  await dialog.getByLabel('Amount').fill('30')
  await dialog.getByLabel('Description').fill('Groceries')
  await dialog.getByRole('button', { name: 'Paid by' }).click()
  await page.getByRole('menuitemradio', { name: /Bob/ }).click()
  await dialog.getByRole('button', { name: 'Add expense' }).click()
  await expect(dialog).toBeHidden()

  await main.getByRole('button', { name: 'Add expense' }).click()
  await dialog.getByLabel('Description').fill('gro')
  await dialog.getByLabel('Suggestions').getByRole('button', { name: /Groceries/ }).click()
  await expect(dialog.getByLabel('Description')).toHaveValue('Groceries')
  await expect(dialog.getByRole('button', { name: 'Paid by' })).toContainText('Bob')
  await expect(dialog.getByLabel('Suggestions')).toHaveCount(0)
})
