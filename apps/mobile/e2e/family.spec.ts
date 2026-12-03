import { givePro } from '../../web/e2e/admin'
import { button, expect, fillExpense, seen, test } from './fixtures'

// Family members (Settlr Pro) on the phone: the people you pay for. Their
// expenses are personal expenses tagged with who they were for.

test('on Free, Family points to Settlr Pro', async ({ user: { page } }) => {
  await page.getByRole('tab', { name: 'Spending' }).click()
  await expect(seen(page, 'Track what you spend on the people you look after')).toBeVisible()
  await button(page, 'Family').click()
  await expect(seen(page, 'Family members come with Settlr Pro')).toBeVisible()
  await expect(button(page, 'Get Settlr Pro')).toBeVisible()

  // No family members, so personal expenses have no "For" chip.
  await page.goBack()
  await button(page, 'Add expense').click()
  await expect(button(page, 'Where it goes: Personal')).toBeVisible()
  await expect(button(page, 'For: you')).toHaveCount(0)
})

test('with Pro, add a family member, spend on them, and remove them', async ({ user: { page, email } }) => {
  givePro(email)
  await page.getByRole('tab', { name: 'Spending' }).click()
  await button(page, 'Family').click()
  await expect(seen(page, 'No family members yet')).toBeVisible()

  // Add Mom; her page opens.
  await button(page, 'Add family member').click()
  await page.getByLabel('Name', { exact: true }).fill('Mom')
  await button(page, 'Add to family').click()
  await expect(page.getByRole('heading', { name: 'Mom' })).toBeVisible()
  await expect(seen(page, 'Parent · not split')).toBeVisible()
  await expect(seen(page, 'Nothing for Mom yet')).toBeVisible()

  // An expense added from her page is for her.
  await button(page, 'Add expense').click()
  await expect(button(page, 'For: Mom')).toBeVisible()
  await expect(seen(page, /For Mom · not split/)).toBeVisible()
  await fillExpense(page, '450', 'Medicines')
  await button(page, 'Add expense').click()
  await expect(seen(page, 'Medicines')).toBeVisible()
  await expect(seen(page, '1 expense')).toBeVisible()
  await expect(seen(page, '₹450', true)).toBeVisible()

  // One from the + bar starts as yours; the For chip puts it on Mom.
  await page.goBack()
  await expect(seen(page, 'Parent · 1 expense')).toBeVisible()
  await page.goBack()
  await button(page, 'Add expense').click()
  await fillExpense(page, '1200', 'Glasses')
  await button(page, 'For: you').click()
  await button(page, 'Mom').click()
  await expect(button(page, 'For: Mom')).toBeVisible()
  await button(page, 'Add expense').click()

  // Spending says who each was for, and the Family card adds them up.
  await expect(seen(page, /^For Mom · /)).toBeVisible()
  await expect(seen(page, '₹1,650 on Mom')).toBeVisible()

  // The expense itself says so too.
  await seen(page, 'Glasses').click()
  await expect(page.getByRole('heading', { name: 'Glasses' })).toBeVisible()
  await expect(seen(page, 'For Mom', true)).toBeVisible()
  await page.goBack()

  // Rename her, then remove her: her expenses stay, as yours.
  await button(page, 'Family').click()
  await button(page, 'Mom').click()
  await button(page, 'Family member options').click()
  await button(page, 'Edit').click()
  await page.getByLabel('Name', { exact: true }).fill('Amma')
  await button(page, 'Save').click()
  await expect(page.getByRole('heading', { name: 'Amma' })).toBeVisible()
  await button(page, 'Family member options').click()
  await button(page, 'Remove Amma').click()
  await page.getByRole('alert').getByRole('button', { name: 'Remove' }).click()
  await expect(seen(page, 'No family members yet')).toBeVisible()
  await page.goBack()
  await expect(seen(page, 'Glasses')).toBeVisible()
  await expect(seen(page, /^For Amma · /)).toBeHidden()
})
