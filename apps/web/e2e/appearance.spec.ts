import { expect, test } from './fixtures'
import { givePro } from './admin'

// Settings → Appearance → Font swaps the UI font right away, is remembered
// in this browser (set again before paint on the next load) and goes back
// to Geist.
test('pick the UI font in settings', async ({ user: { page, email } }) => {
  // Fonts and your own categories are Settlr Pro.
  givePro(email)
  await page.goto('/settings')
  const fonts = page.getByRole('main').getByRole('radiogroup', { name: 'Font' })
  await expect(fonts.getByRole('radio', { name: 'Geist' })).toBeChecked()
  const bodyFont = () => page.evaluate(() => getComputedStyle(document.body).fontFamily)
  expect(await bodyFont()).toContain('Geist')

  await fonts.getByRole('radio', { name: 'Inter' }).click()
  await expect(fonts.getByRole('radio', { name: 'Inter' })).toBeChecked()
  await expect(page.locator('html')).toHaveAttribute('data-font', 'inter')
  expect(await bodyFont()).toMatch(/^[^,]*Inter/)
  // The web font is actually downloaded and used, not only named.
  await expect
    .poll(() =>
      page.evaluate(async () => {
        await document.fonts.ready
        return [...document.fonts].some(
          (face) => face.family.includes('Inter') && face.status === 'loaded',
        )
      }),
    )
    .toBe(true)

  // Remembered on another page load, before the app hydrates.
  await page.goto('/dashboard')
  await expect(page.locator('html')).toHaveAttribute('data-font', 'inter')
  expect(await bodyFont()).toMatch(/^[^,]*Inter/)

  await page.goto('/settings')
  await expect(fonts.getByRole('radio', { name: 'Inter' })).toBeChecked()
  // The newer choices load too.
  await fonts.getByRole('radio', { name: 'Figtree' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-font', 'figtree')
  expect(await bodyFont()).toMatch(/^[^,]*Figtree/)
  await fonts.getByRole('radio', { name: 'System' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-font', 'system')
  expect(await bodyFont()).toMatch(/^ui-sans-serif/)

  await fonts.getByRole('radio', { name: 'Geist' }).click()
  await expect(page.locator('html')).not.toHaveAttribute('data-font')
  expect(await bodyFont()).toContain('Geist')
})
