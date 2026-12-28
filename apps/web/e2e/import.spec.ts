import { expect, test } from './fixtures'

const FILE = `Date,Description,Category,Cost,Currency,Alice,Bob

2026-11-01,Dinner,Dining out,900.00,INR,450.00,-450.00
2026-11-02,Bob paid Alice,Payment,150.00,INR,-150.00,150.00
`

test('a Splitwise export becomes a group with its balances', async ({ user: { page } }) => {
  await page.goto('/groups/import')
  const main = page.getByRole('main')
  await main.locator('input[type="file"]').setInputFiles({ name: 'Flat_4B_2026-11-26_export.csv', mimeType: 'text/csv', buffer: Buffer.from(FILE) })
  await expect(main.getByLabel('Group name')).toHaveValue('Flat 4B')
  await main.getByRole('combobox', { name: 'Which one is you?' }).click()
  await page.getByRole('option', { name: 'Alice' }).click()
  await main.getByRole('button', { name: /^Import/ }).click()
  await page.waitForURL(/\/groups\/(?!import)[^/]+$/)
  await expect(main.getByRole('heading', { name: 'Flat 4B' })).toBeVisible()
  await expect(main.getByRole('region', { name: 'Your balance' })).toContainText('+₹300.00')
})
