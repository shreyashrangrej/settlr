import type { Page } from '@playwright/test'

import { givePro } from './admin'
import { expect, test } from './fixtures'

// The palette's layers and colour rules: the page panel, cards and the
// primary button in both themes, the base tones in Settings, and charts
// that never borrow money's green and red.

test.use({ colorScheme: 'light' })

/** A CSS colour (e.g. `var(--owe)`) as the browser resolves it, rgb(...). */
function resolve(page: Page, color: string) {
  return page.evaluate((value) => {
    const probe = document.createElement('span')
    probe.style.color = value
    document.body.append(probe)
    const rgb = getComputedStyle(probe).color
    probe.remove()
    return rgb
  }, color)
}

const background = (page: Page, selector: string) =>
  page.locator(selector).first().evaluate((el) => getComputedStyle(el).backgroundColor)

/** Adds a personal expense in a category through the expense dialog. */
async function addPersonal(page: Page, amount: string, description: string, category: string) {
  await page.getByRole('main').getByRole('button', { name: 'Add expense' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add expense' })
  await dialog.getByLabel('Amount').fill(amount)
  await dialog.getByLabel('Description').fill(description)
  await dialog.getByRole('button', { name: 'Category' }).click()
  await page.getByRole('menuitemradio', { name: category }).click()
  await dialog.getByRole('button', { name: 'Add expense' }).click()
  await expect(dialog).toBeHidden()
}

test('cards sit on the page panel and the primary button keeps a white label', async ({
  user: { page },
}) => {
  await page.goto('/personal')
  await addPersonal(page, '12', 'Lunch', 'Food')
  await page.goto('/dashboard')
  const card = 'section[aria-labelledby="spend-h"]'
  const addButton = page.getByRole('main').getByRole('button', { name: 'Add expense' })
  await expect(page.locator(card)).toBeVisible()

  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme })
    await expect(page.locator('html')).toHaveClass(theme === 'dark' ? /dark/ : /^(?!.*dark)/)
    // The card is a different tone from the page behind it.
    expect(await background(page, card)).not.toBe(await background(page, 'body'))
    // A white label on the accent fill, in dark too (it was a dark label
    // on a pastel fill). Wait for the 140ms background-color transition to settle.
    await expect(addButton).toHaveCSS('color', 'rgb(255, 255, 255)')
    await expect(addButton).toHaveCSS(
      'background-color',
      await resolve(page, 'var(--accent-fill)'),
    )
  }
})

test('the spending donut and category bars use chart and category hues, not money colours', async ({
  user: { page },
}) => {
  await page.goto('/personal')
  await addPersonal(page, '30', 'Shoes', 'Shopping')
  await addPersonal(page, '8', 'Bus pass', 'Transport')

  // The dashboard's donut: none of its series is the owed green or owe red.
  await page.goto('/dashboard')
  const legend = page.locator('section[aria-labelledby="spend-h"] li > span[aria-hidden="true"]')
  await expect(legend).toHaveCount(3)
  const money = [await resolve(page, 'var(--owed)'), await resolve(page, 'var(--owe)')]
  const dots = await legend.evaluateAll((els) => els.map((el) => getComputedStyle(el).backgroundColor))
  for (const dot of dots) expect(money).not.toContain(dot)
  expect(new Set(dots).size).toBe(3)

  // The monthly recap: each category's bar is in that category's colour.
  await page.goto('/recap')
  const bar = (name: string) =>
    page
      .getByRole('progressbar', { name: `${name} share` })
      .locator('[data-slot="progress-indicator"]')
  await expect(bar('Shopping')).toBeVisible()
  const shopping = await bar('Shopping').evaluate((el) => getComputedStyle(el).backgroundColor)
  const transport = await bar('Transport').evaluate((el) => getComputedStyle(el).backgroundColor)
  expect(shopping).not.toBe(transport)
  expect(shopping).not.toBe(await resolve(page, 'var(--accent)'))
})

test('pick a base tone in settings', async ({ user: { page, email } }) => {
  // Tones, like accents and fonts, are Settlr Pro.
  givePro(email)
  await page.goto('/settings')
  const main = page.getByRole('main')
  const tones = main.getByRole('radiogroup', { name: 'Base tone' })
  await expect(tones.getByRole('radio', { name: 'Warm' })).toBeChecked()
  const html = page.locator('html')
  await expect(html).not.toHaveAttribute('data-tone')
  const warm = await background(page, 'body')
  expect(warm).toBe('rgb(249, 248, 246)')

  await tones.getByRole('radio', { name: 'Cool' }).click()
  await expect(tones.getByRole('radio', { name: 'Cool' })).toBeChecked()
  await expect(html).toHaveAttribute('data-tone', 'cool')
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(247, 248, 250)')

  // Remembered on another page load, before the app hydrates, and it has
  // its own dark version.
  await page.goto('/dashboard')
  await expect(html).toHaveAttribute('data-tone', 'cool')
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(17, 19, 24)')

  await page.goto('/settings')
  await tones.getByRole('radio', { name: 'Neutral' }).click()
  await expect(html).toHaveAttribute('data-tone', 'neutral')
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(20, 20, 20)')

  await tones.getByRole('radio', { name: 'Warm' }).click()
  await expect(html).not.toHaveAttribute('data-tone')
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(22, 22, 21)')
})

test('base tone is locked without Pro', async ({ user: { page } }) => {
  await page.goto('/settings')
  const tones = page.getByRole('main').getByRole('radiogroup', { name: 'Base tone' })
  await expect(tones.getByRole('radio', { name: 'Cool' })).toBeDisabled()
})
