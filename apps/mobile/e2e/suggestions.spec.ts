import { button, createGroup, expect, fillExpense, seen, test, typeAmount } from './fixtures'

test('Add expense remembers what you usually do with a description', async ({ user: { page } }) => {
  await createGroup(page, 'Flat 4B', ['Ira'])

  // The first time: a category picked by hand, and Ira paid.
  await button(page, 'Add expense to Flat 4B').click()
  await fillExpense(page, '300', 'Kabir’s farewell')
  await button(page, 'Change category').click()
  await page.getByRole('button', { name: 'Gifts', exact: true }).filter({ visible: true }).first().click()
  await button(page, 'Equally · 2').click()
  await button(page, 'Paid by Ira').click()
  await button(page, 'Done').click()
  await button(page, 'Add expense').click()
  await expect(seen(page, 'Ira paid ₹300 · 2 people')).toBeVisible()

  // Next time, a few letters bring it all back.
  await button(page, 'Add expense to Flat 4B').click()
  await typeAmount(page, '250')
  await page.getByLabel('Description').filter({ visible: true }).first().fill('kabir')
  await button(page, 'Use Kabir’s farewell, Gifts').click()
  await expect(page.getByLabel('Description').filter({ visible: true }).first()).toHaveValue('Kabir’s farewell')
  await expect(button(page, 'Category: Gifts')).toBeVisible()
  await expect(seen(page, 'Paid by Ira')).toBeVisible()
  await button(page, 'Add expense').click()
  await expect(seen(page, 'Ira paid ₹250 · 2 people')).toBeVisible()
})
