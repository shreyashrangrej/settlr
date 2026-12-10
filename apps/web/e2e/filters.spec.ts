import type { Page } from '@playwright/test'

import { createGroup, expect, test } from './fixtures'

async function addCategorizedExpense(
  page: Page,
  amount: string,
  description: string,
  category?: string,
) {
  await page.getByRole('main').getByRole('button', { name: 'Add expense' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Amount').fill(amount)
  await dialog.getByLabel('Description').fill(description)
  if (category) {
    await dialog.getByRole('button', { name: 'Category' }).click()
    await page.getByRole('menuitemradio', { name: category }).click()
  }
  await dialog.getByRole('button', { name: 'Add expense' }).click()
  await expect(dialog).toBeHidden()
}

test('group expense sort, category, search-enter and clear filters update rows shallowly', async ({
  user: { page },
}) => {
  await createGroup(page, 'Filter Trip', ['Bob'])
  const main = page.getByRole('main')

  await addCategorizedExpense(page, '20', 'Pizza')
  await addCategorizedExpense(page, '50', 'Taxi ride', 'Transport')
  await addCategorizedExpense(page, '10', 'Museum', 'Entertainment')

  const firstCells = main.locator('tbody tr td:first-child')
  await expect(firstCells).toHaveCount(3)

  // Sort by smallest first -> Museum ($10), Pizza ($20), Taxi ride ($50).
  await main.getByRole('combobox', { name: 'Sort' }).click()
  await page.getByRole('option', { name: 'Smallest first' }).click()
  await expect(page).toHaveURL(/sort=amount/)
  await expect(page).toHaveURL(/order=asc/)
  await expect(firstCells.first()).toContainText('Museum')
  await expect(firstCells.last()).toContainText('Taxi ride')

  // Sort by largest first -> Taxi ride ($50) moves to top.
  await main.getByRole('combobox', { name: 'Sort' }).click()
  await page.getByRole('option', { name: 'Largest first' }).click()
  await expect(firstCells.first()).toContainText('Taxi ride')
  await expect(firstCells.last()).toContainText('Museum')

  // Filter by category -> only Transport row stays.
  await main.getByRole('combobox', { name: 'Category' }).click()
  await page.getByRole('option', { name: 'Transport' }).click()
  await expect(page).toHaveURL(/category=transport/)
  await expect(firstCells).toHaveCount(1)
  await expect(firstCells.first()).toContainText('Taxi ride')

  // Search via Enter key shows empty state on miss, and Clear filters restores all rows.
  const searchBox = main.getByRole('searchbox', { name: 'Search expenses' })
  await searchBox.fill('nomatch')
  await searchBox.press('Enter')
  await expect(page).toHaveURL(/q=nomatch/)
  await expect(main.getByText('No matches')).toBeVisible()

  await main.getByRole('link', { name: 'Clear filters' }).click()
  await expect(firstCells).toHaveCount(3)
  await expect(page).not.toHaveURL(/category=/)
  await expect(page).not.toHaveURL(/q=/)

  // Search via Enter key matches a single expense.
  await searchBox.fill('pizza')
  await searchBox.press('Enter')
  await expect(page).toHaveURL(/q=pizza/)
  await expect(firstCells).toHaveCount(1)
  await expect(firstCells.first()).toContainText('Pizza')
})

test('personal expense sort and category filters update rows shallowly', async ({
  user: { page },
}) => {
  await page.goto('/personal')
  const main = page.getByRole('main')

  await addCategorizedExpense(page, '5', 'Coffee')
  await addCategorizedExpense(page, '12', 'Metro', 'Transport')

  const firstCells = main.locator('tbody tr td:first-child')
  await expect(firstCells).toHaveCount(2)

  await main.getByRole('combobox', { name: 'Sort' }).click()
  await page.getByRole('option', { name: 'Largest first' }).click()
  await expect(page).toHaveURL(/sort=amount/)
  await expect(firstCells.first()).toContainText('Metro')

  await main.getByRole('combobox', { name: 'Category' }).click()
  await page.getByRole('option', { name: 'Food' }).click()
  await expect(page).toHaveURL(/category=food/)
  await expect(firstCells).toHaveCount(1)
  await expect(firstCells.first()).toContainText('Coffee')
})

test('/groups and /dashboard render and hydrate prefetched groups even if the WebSocket stalls', async ({
  user: { page },
}) => {
  await createGroup(page, 'Prefetch Check', ['Bob'])

  // Hold the Convex sync WebSocket open without answering so only SSR-prefetched
  // cache entries can satisfy `useSuspenseQuery(api.groups.list, {})`.
  await page.routeWebSocket(/\/api\/.*\/sync/, () => {})

  const isHydrated = (loc: ReturnType<Page['locator']>) =>
    loc.evaluate((el) => Object.keys(el).some((k) => k.startsWith('__reactFiber')))

  await page.goto('/groups')
  const main = page.getByRole('main')
  const groupsH1 = main.getByRole('heading', { level: 1, name: 'Groups' })
  await expect(groupsH1).toBeVisible()
  await expect(main.getByText('Prefetch Check')).toBeVisible()
  await expect.poll(() => isHydrated(groupsH1)).toBe(true)

  await page.goto('/dashboard')
  const dashH1 = main.getByRole('heading', { level: 1 })
  await expect(dashH1).toBeVisible()
  await expect(main.getByRole('link', { name: 'Prefetch Check' })).toBeVisible()
  await expect(main.getByRole('button', { name: 'Add to Prefetch Check' })).toBeVisible()
  await expect.poll(() => isHydrated(dashH1)).toBe(true)
})

test('closed notification bell skips notifications:list until opened', async ({
  user: { page },
}) => {
  const sentFrames: Array<string> = []
  await page.routeWebSocket(/\/api\/.*\/sync/, (ws) => {
    const server = ws.connectToServer()
    ws.onMessage((msg) => {
      if (typeof msg === 'string') sentFrames.push(msg)
      server.send(msg)
    })
    server.onMessage((msg) => ws.send(msg))
  })

  await page.goto('/friends')
  await expect(page.getByRole('main').getByRole('heading', { level: 1, name: 'Friends' })).toBeVisible()
  // Wait for initial live subscriptions (including unreadCount) to register.
  await expect.poll(() => sentFrames.some((f) => f.includes('notifications:unreadCount'))).toBe(true)
  expect(sentFrames.some((f) => f.includes('notifications:list'))).toBe(false)

  // Opening the bell subscribes on demand and loads the preview.
  await page.getByRole('button', { name: /^Notifications/ }).click()
  await expect(page.getByText('You’re all caught up.')).toBeVisible()
  expect(sentFrames.some((f) => f.includes('notifications:list'))).toBe(true)
})
