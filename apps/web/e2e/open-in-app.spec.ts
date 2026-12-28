import { devices } from '@playwright/test'

import { createGroup, expect, signIn, test, uniqueEmail } from './fixtures'

// An invite opened in an Android phone's browser offers the Settlr app; other
// browsers don't see it.
test('a join link offers the Android app on an Android phone only', async ({ user: { page }, browser }) => {
  await createGroup(page, 'Goa trip', ['Bob'])
  await page.getByRole('main').getByRole('button', { name: 'More group actions' }).click()
  await page.getByRole('menuitem', { name: 'Invite and share links' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Turn on' }).first().click()
  const path = new URL(await dialog.getByLabel('Join link').inputValue()).pathname
  expect(path).toMatch(/^\/join\/.+/)

  const phone = await browser.newContext({ ...devices['Pixel 7'] })
  const bob = await phone.newPage()
  const open = bob.getByRole('link', { name: 'Open in the Settlr app' })
  await bob.goto(path)
  await expect(open).toHaveAttribute('href', `settlr:/${path}`)
  await signIn(bob, uniqueEmail('Bob'))
  await bob.goto(path)
  await expect(bob.getByRole('button', { name: 'Join group' })).toBeVisible()
  await expect(open).toHaveAttribute('href', `settlr:/${path}`)
  await phone.close()

  const desktop = await browser.newContext()
  const other = await desktop.newPage()
  await other.goto(path)
  await expect(other.getByText(/You’ve been invited/)).toBeVisible()
  await expect(other.getByRole('link', { name: 'Open in the Settlr app' })).toHaveCount(0)
  await desktop.close()
})

// Without a release key's fingerprint the site vouches for no app.
test('no app may open the site’s links until its key is set', async ({ request }) => {
  const response = await request.get('/.well-known/assetlinks.json')
  expect(response.ok()).toBe(true)
  expect(response.headers()['content-type']).toContain('application/json')
  expect(await response.json()).toEqual([])
})
