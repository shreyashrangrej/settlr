import { expect, test } from './fixtures'

// The thin bar at the top of the window runs while the next page loads (the
// page you're on stays up meanwhile), then fills and goes away once it's
// there.
test('a progress bar runs while the next page loads', async ({ user: { page } }) => {
  const bar = page.locator('[data-slot="navigation-progress"]')

  // Slow the page's server render down, so the load is long enough to see,
  // and start over so it can't have been loaded ahead already.
  await page.route('**/groups**', async (route) => {
    if (route.request().headers()['rsc']) await new Promise((r) => setTimeout(r, 2000))
    await route.continue()
  })
  // The first request for a page comes from the running app, so from then on
  // it handles clicks.
  const running = page.waitForRequest((r) => r.headers()['rsc'] === '1')
  await page.goto('/dashboard')
  await running
  await expect(bar).toHaveAttribute('data-state', 'idle')

  await page.getByRole('navigation').getByRole('link', { name: 'Groups' }).first().click()
  await expect(bar).toHaveAttribute('data-state', 'loading')
  // It creeps forward while it waits.
  const offset = () =>
    bar.locator('> div').evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m41)
  const before = await offset()
  await expect.poll(offset).toBeGreaterThan(before)

  await expect(page.getByRole('main').getByRole('heading', { name: 'Groups' })).toBeVisible()
  await expect(bar).toHaveAttribute('data-state', 'idle')
})

// The bar's steps used to go through React, and each one made it start over
// on the page it was rendering behind the bar. When that takes longer than a
// step (a long list on a slow phone), the page took many seconds to come.
test('the bar creeps forward without React doing anything', async ({ user: { page } }) => {
  const bar = page.locator('[data-slot="navigation-progress"]')
  // React tells its dev tools about each update it puts on the page.
  await page.addInitScript(() => {
    const hook = {
      supportsFiber: true,
      commits: 0,
      inject: () => 1,
      onCommitFiberRoot: () => void hook.commits++,
      onCommitFiberUnmount: () => {},
    }
    Object.assign(window, { __REACT_DEVTOOLS_GLOBAL_HOOK__: hook })
  })
  const commits = () =>
    page.evaluate(
      () => (window as unknown as { __REACT_DEVTOOLS_GLOBAL_HOOK__: { commits: number } }).__REACT_DEVTOOLS_GLOBAL_HOOK__.commits,
    )
  const offset = () =>
    bar.locator('> div').evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m41)

  let arrive = () => {}
  const arrived = new Promise<void>((resolve) => (arrive = resolve))
  await page.route('**/groups**', async (route) => {
    if (route.request().headers()['rsc']) await arrived
    await route.continue()
  })
  const running = page.waitForRequest((r) => r.headers()['rsc'] === '1')
  await page.goto('/dashboard')
  await running
  expect(await commits()).toBeGreaterThan(0)
  await page.getByRole('navigation').getByRole('link', { name: 'Groups' }).first().click()
  await expect(bar).toHaveAttribute('data-state', 'loading')

  // Something else may still be settling at first, so any second will do in
  // which the bar moves (four steps) and React doesn't.
  await expect
    .poll(async () => {
      const [from, before] = [await offset(), await commits()]
      await page.waitForTimeout(1000)
      return { moved: (await offset()) > from, updates: (await commits()) - before }
    })
    .toEqual({ moved: true, updates: 0 })

  arrive()
  await expect(page.getByRole('main').getByRole('heading', { name: 'Groups' })).toBeVisible()
  await expect(bar).toHaveAttribute('data-state', 'idle')
})
