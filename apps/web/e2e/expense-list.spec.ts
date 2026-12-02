import { addExpense, expect, test } from './fixtures'

// A long description used to run over the Date column instead of being cut
// off with an ellipsis: the cell's grid track grew to the title's full width.
// And in the dashboard's narrow column the other columns left the
// description no room at all, so they now fold by the table's own width.
const TITLE = 'Mosquito net from Meesho for the bedroom window and the balcony door'

for (const width of [1280, 1920]) {
  test(`long expense titles stay in their column (${width}px wide)`, async ({
    user: { page },
  }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/personal')
    await addExpense(page, '328', TITLE)

    for (const path of ['/personal', '/dashboard']) {
      await page.goto(path)
      const title = page.getByRole('main').getByTitle(TITLE)
      await expect(title).toBeVisible()
      const layout = await title.evaluate((element) => {
        const cell = element.closest('td')!
        return {
          titleWidth: element.getBoundingClientRect().width,
          titleRight: element.getBoundingClientRect().right,
          cellRight: cell.getBoundingClientRect().right,
          truncated: element.scrollWidth > element.clientWidth,
        }
      })
      expect(layout.titleRight, path).toBeLessThanOrEqual(layout.cellRight)
      expect(layout.truncated, path).toBe(true)
      expect(layout.titleWidth, path).toBeGreaterThan(100)
    }
  })
}
