import { expect, test } from './fixtures'
import { givePro } from './admin'

// Your own categories: made from the Add expense dialog, used on an
// expense, given a budget limit, and renamed from the budget card.

test('make a category, file an expense under it, then rename it', async ({ user: { page, email } }) => {
  // Fonts and your own categories are Settlr Pro.
  givePro(email)
  await page.goto('/personal')
  const main = page.getByRole('main')
  await main.getByRole('button', { name: 'Add expense' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add expense' })
  await dialog.getByLabel('Amount').fill('25')
  await dialog.getByLabel('Description').fill('Dog food')

  // The category menu has the new built-ins and a way to add your own.
  await dialog.getByRole('button', { name: 'Category' }).click()
  await expect(page.getByRole('menuitemradio', { name: 'Subscriptions' })).toBeVisible()
  await page.getByRole('menuitem', { name: 'Edit categories…' }).click()
  const categories = page.getByRole('dialog', { name: 'Your categories' })
  await categories.getByRole('button', { name: 'New category' }).click()
  await categories.getByLabel('Name').fill('Pets')
  await categories.getByRole('radio', { name: 'paw print' }).click()
  await categories.getByRole('radio', { name: 'amber' }).click()
  await categories.getByRole('button', { name: 'Add category' }).click()
  await expect(categories.getByRole('list', { name: 'Your categories' })).toContainText('Pets')
  await page.keyboard.press('Escape')
  await expect(categories).toBeHidden()

  await dialog.getByRole('button', { name: 'Category' }).click()
  await page.getByRole('menuitemradio', { name: 'Pets' }).click()
  await expect(dialog.getByRole('button', { name: 'Category' })).toContainText('Pets')
  await dialog.getByRole('button', { name: 'Add expense' }).click()
  await expect(dialog).toBeHidden()
  await expect(main.getByRole('cell', { name: /^Dog food/ })).toContainText('Pets')

  // The budget card lists it for a limit, and renames it.
  await page.goto('/budget')
  await main.getByRole('button', { name: 'Set monthly budget' }).click()
  const budget = page.getByRole('dialog')
  await budget.getByLabel('Amount per month').fill('1000')
  await budget.getByRole('button', { name: 'Save budget' }).click()
  await expect(budget).toBeHidden()
  await main.getByRole('button', { name: 'Set Pets limit' }).click()
  await main.getByLabel('Pets limit').fill('100')
  await main.getByRole('button', { name: 'Save' }).click()
  await expect(main.getByRole('progressbar', { name: 'Pets used' })).toBeVisible()

  await main.getByRole('button', { name: 'Edit categories' }).click()
  await categories.getByRole('button', { name: 'Edit Pets' }).click()
  await categories.getByLabel('Name').fill('Dogs')
  await categories.getByRole('button', { name: 'Save' }).click()
  await expect(categories.getByRole('list', { name: 'Your categories' })).toContainText('Dogs')
  await page.keyboard.press('Escape')
  await expect(main.getByRole('button', { name: 'Set Dogs limit' })).toBeVisible()

  // The expense follows the rename.
  await page.goto('/personal')
  await expect(main.getByRole('cell', { name: /^Dog food/ })).toContainText('Dogs')

  // Deleting it puts the expense back under Other.
  await page.goto('/budget')
  await main.getByRole('button', { name: 'Edit categories' }).click()
  await categories.getByRole('button', { name: 'Delete Dogs' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click()
  await expect(categories.getByRole('list', { name: 'Your categories' })).toBeHidden()
  await page.keyboard.press('Escape')
  await page.goto('/personal')
  await expect(main.getByRole('cell', { name: /^Dog food/ })).toContainText('Other')
})
