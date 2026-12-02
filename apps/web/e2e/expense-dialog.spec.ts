import { expect, test } from './fixtures'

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
