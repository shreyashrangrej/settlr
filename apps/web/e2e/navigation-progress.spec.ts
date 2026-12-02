import { expect, test } from './fixtures'

// The thin bar at the top of the window runs while the next page loads,
// including while its skeleton is up after the URL has already changed,
// then fills and goes away once the page is there.
test('a progress bar runs while the next page loads', async ({ user: { page } }) => {
  const bar = page.locator('[data-slot="navigation-progress"]')
  await expect(bar).toHaveAttribute('data-state', 'idle')

  // Slow the page's server render down, so the load is long enough to see.
  await page.route('**/groups**', async (route) => {
    if (route.request().headers()['rsc']) await new Promise((r) => setTimeout(r, 2000))
    await route.continue()
  })

  await page.getByRole('navigation').getByRole('link', { name: 'Groups' }).first().click()
  await expect(bar).toHaveAttribute('data-state', 'loading')
  // It creeps forward while it waits.
  const offset = () =>
    bar.locator('> div').evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m41)
  const before = await offset()
  await expect.poll(offset).toBeGreaterThan(before)

  await expect(page.getByRole('main').getByRole('heading', { name: 'Groups' })).toBeVisible()
  await expect(page.getByRole('status', { name: 'Loading' })).toBeHidden()
  await expect(bar).toHaveAttribute('data-state', 'idle')
})
