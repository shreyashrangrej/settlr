import { expect, test } from './fixtures'
import { givePro } from './admin'

// Family members (Settlr Pro): the people you pay for. Their expenses are
// personal expenses tagged with who they were for; nothing is split.

test('on Free, Family points to Pro and adding someone is refused', async ({ user: { page } }) => {
  const main = page.getByRole('main')
  await page.goto('/family')
  await expect(main.getByRole('heading', { name: 'Family', level: 1 })).toBeVisible()
  await expect(main.getByText('Family members come with Settlr Pro.')).toBeVisible()
  await expect(main.getByRole('link', { name: 'Get Settlr Pro' })).toHaveAttribute('href', '/pro')

  await main.getByRole('button', { name: /Add family member/ }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name').fill('Mom')
  await dialog.getByRole('button', { name: 'Add family member' }).click()
  await expect(dialog.getByText('Family members are part of Settlr Pro.')).toBeVisible()
  const toast = page.locator('[data-sonner-toast]').filter({ hasText: 'Settlr Pro' })
  await expect(toast.getByRole('button', { name: 'Upgrade' })).toBeVisible()

  // No family members means no "For" chip on personal expenses.
  await page.goto('/personal')
  await main.getByRole('button', { name: 'Add expense' }).click()
  await expect(page.getByRole('dialog').getByRole('button', { name: 'For' })).toHaveCount(0)
})

test('with Pro, track what you spend on each family member', async ({ user: { page, email } }) => {
  givePro(email)
  const main = page.getByRole('main')

  // Add Mom from the Family page; it opens her page.
  await page.goto('/family')
  await expect(main.getByText('No family members yet')).toBeVisible()
  await main.getByRole('button', { name: 'Add family member' }).first().click()
  let dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name').fill('Mom')
  await dialog.getByRole('button', { name: 'Add family member' }).click()
  await page.waitForURL(/\/family\/[^/?]+$/)
  await expect(main.getByRole('heading', { name: 'Mom', level: 1 })).toBeVisible()
  await expect(main.getByText('Parent · What you spend on Mom, not split')).toBeVisible()

  // An expense added here is for her.
  await main.getByRole('button', { name: 'Add expense' }).click()
  dialog = page.getByRole('dialog')
  await expect(dialog.getByText('Personal · for Mom, not split')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'For' })).toHaveText(/For Mom/)
  await dialog.getByLabel('Amount').fill('450')
  await dialog.getByLabel('Description').fill('Medicines')
  await dialog.getByRole('button', { name: 'Add expense' }).click()
  await expect(dialog).toBeHidden()
  await expect(main.getByRole('row', { name: /Medicines/ }).getByRole('link', { name: 'For Mom' })).toBeVisible()
  await expect(main.getByRole('region', { name: /Spent in/ })).toContainText('450.00')

  // Add Dad, then tag a Personal expense with him through the For chip.
  await page.goto('/family')
  await main.getByRole('button', { name: 'Add family member' }).first().click()
  dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name').fill('Dad')
  await dialog.getByRole('button', { name: 'Add family member' }).click()
  await page.waitForURL(/\/family\/[^/?]+$/)

  await page.goto('/personal')
  await main.getByRole('button', { name: 'Add expense' }).click()
  dialog = page.getByRole('dialog')
  await dialog.getByLabel('Amount').fill('1200')
  await dialog.getByLabel('Description').fill('Glasses')
  await dialog.getByRole('button', { name: 'For' }).click()
  await page.getByRole('menuitemradio', { name: 'Dad' }).click()
  await expect(dialog.getByRole('button', { name: 'For' })).toHaveText(/For Dad/)
  await dialog.getByRole('button', { name: 'Add expense' }).click()
  await expect(dialog).toBeHidden()
  // Personal has both, each saying who it was for, plus your own.
  await main.getByRole('button', { name: 'Add expense' }).click()
  dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('button', { name: 'For' })).toHaveText(/For you/)
  await dialog.getByLabel('Amount').fill('80')
  await dialog.getByLabel('Description').fill('Coffee')
  await dialog.getByRole('button', { name: 'Add expense' }).click()
  await expect(dialog).toBeHidden()
  await expect(main.getByRole('link', { name: 'For Mom' })).toBeVisible()
  await expect(main.getByRole('link', { name: 'For Dad' })).toBeVisible()
  await expect(main.getByRole('row', { name: /Coffee/ }).getByText('Just you')).toBeVisible()

  // The Family page adds up each of them.
  await page.goto('/family')
  const mom = main.getByRole('link', { name: /Mom/ })
  await expect(mom.getByText('Parent')).toBeVisible()
  await expect(mom.getByText('1 expense')).toBeVisible()
  await expect(main.getByRole('link', { name: /Dad/ }).getByText(/1,200\.00/)).toBeVisible()

  // Rename Mom, then remove her: her expense stays, as yours.
  await mom.click()
  await page.waitForURL(/\/family\/[^/?]+$/)
  await main.getByRole('button', { name: 'Edit' }).click()
  dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name').fill('Amma')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toBeHidden()
  await expect(main.getByRole('heading', { name: 'Amma', level: 1 })).toBeVisible()
  await main.getByRole('button', { name: 'Remove Amma' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click()
  await page.waitForURL('**/family')
  await expect(main.getByRole('link', { name: /Amma/ })).toHaveCount(0)

  await page.goto('/personal')
  await expect(main.getByRole('row', { name: /Medicines/ }).getByText('Just you')).toBeVisible()
  await expect(main.getByRole('link', { name: 'For Dad' })).toBeVisible()
})
