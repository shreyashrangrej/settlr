import { createGroup, expect, saved, test } from './fixtures'

// The Add expense dialog's amount box used to run past the dialog's right
// edge and give its body a sideways scrollbar on narrow windows: the big
// amount input kept its default 20-character width.
for (const width of [390, 768, 1117, 1280]) {
  test(`the add expense dialog doesn't scroll sideways (${width}px wide)`, async ({
    user: { page },
  }) => {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/personal')
    await page.getByRole('main').getByRole('button', { name: 'Add expense' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByLabel('Amount')).toBeFocused()

    const layout = await dialog.evaluate((element) => {
      const scrollsSideways = [...element.querySelectorAll<HTMLElement>('*')].filter(
        (node) =>
          node.clientWidth > 1 &&
          !(node instanceof HTMLInputElement) &&
          node.scrollWidth > node.clientWidth &&
          getComputedStyle(node).overflowX !== 'visible',
      )
      const amountBox = element.querySelector('[aria-label="Description"]')!.parentElement!
      const tags = element.querySelector('input[placeholder^="goa-trip"]')!
      return {
        scrollsSideways: scrollsSideways.map((node) => node.className),
        amountBoxRight: amountBox.getBoundingClientRect().right,
        tagsRight: tags.getBoundingClientRect().right,
      }
    })
    expect(layout.scrollsSideways).toEqual([])
    // The amount box lines up with the fields below it.
    expect(layout.amountBoxRight).toBeLessThanOrEqual(layout.tagsRight + 0.5)
  })
}

test('the amount takes a sum and saves its total', async ({ user: { page } }) => {
  await page.goto('/personal')
  const main = page.getByRole('main')
  await main.getByRole('button', { name: 'Add expense' }).click()
  const dialog = page.getByRole('dialog')
  const amount = dialog.getByLabel('Amount')
  await amount.fill('56+28')
  await expect(dialog.getByRole('status', { name: 'Total' })).toHaveText(/^= \D*84\.00$/)
  await amount.fill('56+')
  await expect(dialog.getByRole('status', { name: 'Total' })).toHaveText('Keep typing…')
  await amount.fill('(56+28)*2')
  await dialog.getByLabel('Description').fill('Snacks')
  // Leaving the box puts the total in its place.
  await expect(amount).toHaveValue('168.00')
  await dialog.getByRole('button', { name: 'Add expense' }).click()
  await expect(dialog).toBeHidden()
  await expect(main.getByRole('row', { name: /Snacks/ })).toContainText('168.00')
})

test('editing can clear the tags and the other currency', async ({ user: { page } }) => {
  await createGroup(page, 'Goa trip', ['Ira'])
  const main = page.getByRole('main')
  const dialog = page.getByRole('dialog')
  await main.getByRole('button', { name: 'Add expense' }).click()
  await dialog.getByLabel('Description').fill('Shack dinner')
  await dialog.getByLabel('Amount').fill('10')
  await dialog.getByRole('checkbox', { name: 'Paid in another currency' }).click()
  await dialog.locator('#expense-rate').fill('90')
  await dialog.getByLabel('Tags').fill('beach')
  await dialog.getByRole('button', { name: 'Add expense' }).click()
  await expect(dialog).toBeHidden()
  await saved(page)
  const row = main.getByRole('row', { name: /Shack dinner/ })
  await expect(row).toContainText('900.00')
  await expect(row).toContainText('10.00')
  await expect(row).toContainText('beach')

  await row.getByRole('button').last().click()
  await page.getByRole('menuitem', { name: 'Edit' }).click()
  await dialog.getByRole('checkbox', { name: 'Paid in another currency' }).click()
  await dialog.getByLabel('Amount').fill('900')
  await dialog.getByLabel('Tags').fill('')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toBeHidden()
  await expect(row).toContainText('900.00')
  await expect(row).not.toContainText('beach')
  await expect(row).not.toContainText('$10.00')
  await expect(row).not.toContainText('€10.00')
})
