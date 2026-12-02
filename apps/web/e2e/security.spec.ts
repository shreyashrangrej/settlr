import { addExpense, createGroup, expect, otherUser, test } from './fixtures'

// Fixes from the security audit that show up at the edges of the app: the
// headers every page is sent with, the Android sign-in proxy, the MCP
// endpoint's limits, and a group owner getting back what a member deleted.

test('pages can’t be framed and send the other security headers', async ({ request }) => {
  for (const path of ['/', '/connect']) {
    const response = await request.get(path)
    const headers = response.headers()
    expect(headers['content-security-policy']).toContain("frame-ancestors 'none'")
    expect(headers['x-frame-options']).toBe('DENY')
    expect(headers['x-content-type-options']).toBe('nosniff')
    expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin')
    expect(headers['x-powered-by']).toBeUndefined()
  }
})

test('the Android sign-in proxy only redirects to Google', async ({ request }) => {
  const proxy = (target: string) =>
    request.get(
      `/api/auth/expo-authorization-proxy?${new URLSearchParams({ authorizationURL: target })}`,
      { maxRedirects: 0 },
    )
  const evil = await proxy('https://evil.example/?state=abc')
  expect(evil.status()).toBe(400)
  expect(evil.headers().location).toBeUndefined()

  const google = await proxy('https://accounts.google.com/o/oauth2/v2/auth?state=abc')
  expect(google.status()).toBe(302)
  expect(google.headers().location).toMatch(/^https:\/\/accounts\.google\.com\//)
})

test('MCP refuses big batches before looking at the token', async ({ request }) => {
  const message = (id: number) => ({ jsonrpc: '2.0', id, method: 'tools/list' })
  const batch = await request.post('/api/mcp', {
    data: Array.from({ length: 11 }, (_, i) => message(i)),
  })
  expect(batch.status()).toBe(400)
  // A normal request without a token still gets the sign-in challenge.
  const single = await request.post('/api/mcp', { data: message(1) })
  expect(single.status()).toBe(401)
})

test('the owner can restore an expense a member deleted', async ({ user: { page }, browser }) => {
  await createGroup(page, 'Flat 9', ['Bob'])
  await addExpense(page, '60', 'Internet')
  const groupUrl = page.url()

  await page.getByRole('button', { name: 'More group actions' }).click()
  await page.getByRole('menuitem', { name: 'Invite and share links' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Turn on' }).first().click()
  const inviteUrl = await page.getByRole('textbox', { name: 'Join link' }).inputValue()
  await page.keyboard.press('Escape')

  // Bob joins and deletes Alice's expense.
  const bob = await otherUser(browser, 'Bob')
  await bob.page.goto(inviteUrl)
  await bob.page.getByRole('radio', { name: 'Bob' }).click()
  await bob.page.getByRole('button', { name: 'Join group' }).click()
  await bob.page.waitForURL(/\/groups\/[^/]+$/)
  const bobMain = bob.page.getByRole('main')
  await bobMain.getByRole('button', { name: 'Options for Internet' }).click()
  await bob.page.getByRole('menuitem', { name: 'Delete' }).click()
  await bob.page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click()
  await expect(bobMain.getByRole('cell', { name: /^Internet/ })).toBeHidden()
  await bob.close()

  // Alice finds it in her trash, marked as Bob's doing, and restores it.
  await page.goto('/trash')
  const main = page.getByRole('main')
  await expect(main.getByText('Internet')).toBeVisible()
  await expect(main.getByText(/deleted by Bob Test/)).toBeVisible()
  await main.getByRole('button', { name: 'Restore' }).click()
  await expect(main.getByText('Trash is empty')).toBeVisible()

  await page.goto(groupUrl)
  await expect(main.getByRole('cell', { name: /^Internet/ })).toBeVisible()
  await expect(main.getByRole('region', { name: 'Your balance' })).toContainText('+$30.00')
})
