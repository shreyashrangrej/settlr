import type { Page, Request, WebSocketRoute } from '@playwright/test'

import { givePro } from './admin'
import { addExpense, createGroup, enterCode, expect, saved, test, uniqueEmail } from './fixtures'

// The things that keep the app quick, each checked by what it does rather
// than by a stopwatch: how often the page asks for something, and what's on
// screen before an answer is in.

/** Asks for a whole page (links also prefetch just its frame). */
const isPageLoad = (request: Request) =>
  request.headers()['rsc'] === '1' && !request.headers()['next-router-prefetch']

/** Resolves once the app has loaded `path` in the background. */
const loadedAhead = (page: Page, path: string) =>
  page.waitForEvent('requestfinished', (r) => new URL(r.url()).pathname === path && isPageLoad(r))

test('a page you go to opens without waiting for the server', async ({ user: { page } }) => {
  const ahead = ['/groups', '/friends', '/personal', '/expenses', '/budget'].map((path) =>
    loadedAhead(page, path),
  )
  await page.reload()
  await Promise.all(ahead)

  // From here on the server doesn't answer for pages at all.
  await page.route('**/*', (route) => (isPageLoad(route.request()) ? route.abort() : route.fallback()))
  const nav = page.getByRole('navigation', { name: 'Main' })
  for (const [link, heading] of [
    ['Groups', 'Groups'],
    ['Friends', 'Friends'],
    ['Personal', 'Personal expenses'],
    ['Groups', 'Groups'],
  ]) {
    await nav.getByRole('link', { name: link, exact: true }).first().click()
    await expect(page.getByRole('main').getByRole('heading', { level: 1, name: heading })).toBeVisible()
  }
})

test('a page loaded ahead never shows what was true before your change', async ({ user: { page } }) => {
  const ahead = loadedAhead(page, '/personal')
  await page.reload()
  await ahead

  // Added from the search palette, without the personal page ever open.
  await page.keyboard.press('ControlOrMeta+k')
  const palette = page.getByRole('dialog')
  await palette.getByRole('option', { name: /personal expense/i }).first().click()
  const form = page.getByRole('dialog')
  await form.getByLabel('Amount').fill('12.50')
  await form.getByLabel('Description').fill('Train ticket')
  await form.getByRole('button', { name: 'Add expense' }).click()
  await expect(page.getByText('Expense added')).toBeVisible()

  await page.evaluate(() => {
    const seen = ((window as unknown as { seen: Array<string> }).seen = [])
    new MutationObserver(() => {
      const text = document.querySelector('main')?.textContent ?? ''
      if (/No expenses in/.test(text)) (seen as Array<string>).push(text)
    }).observe(document.body, { childList: true, subtree: true, characterData: true })
  })
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Personal' }).click()
  await expect(page.getByRole('main').getByRole('cell', { name: /^Train ticket/ })).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { seen: Array<string> }).seen)).toEqual([])
})

test('the page signs in to the live connection once', async ({ user: { page } }) => {
  const sent: Array<string> = []
  const failed: Array<string> = []
  page.on('websocket', (ws) => {
    ws.on('framesent', ({ payload }) => {
      sent.push((JSON.parse(String(payload)) as { type: string }).type)
    })
    ws.on('framereceived', ({ payload }) => {
      if (String(payload).includes('"QueryFailed"')) failed.push(String(payload))
    })
  })
  const asked: Array<string> = []
  page.on('request', (r) => {
    if (r.url().includes('/api/auth/')) asked.push(new URL(r.url()).pathname)
  })
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect.poll(() => sent).toContain('ModifyQuerySet')
  // Signing in a second time used to come within a second of the first.
  await page.waitForTimeout(3000)
  expect(sent.filter((type) => type === 'Authenticate')).toHaveLength(1)
  expect(failed).toEqual([])
  expect(asked).toEqual([])
})

test('signing in from a public page starts a connection that waits for it', async ({ page }) => {
  await page.goto('/settings')
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible()
  await page.getByRole('link', { name: 'Settlr, home' }).first().click()

  const sent: Array<string> = []
  const failed: Array<string> = []
  const open = new Set<unknown>()
  page.on('websocket', (ws) => {
    if (!ws.url().includes('/sync')) return
    open.add(ws)
    ws.on('close', () => open.delete(ws))
    ws.on('framesent', ({ payload }) => {
      sent.push((JSON.parse(String(payload)) as { type: string }).type)
    })
    ws.on('framereceived', ({ payload }) => {
      if (String(payload).includes('"QueryFailed"')) failed.push(String(payload))
    })
  })
  // Without loading a page afresh, which would start one anyway.
  await enterCode(page, uniqueEmail('cara'), 'Cara Test')
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Personal' }).click()
  await expect(page.getByRole('main').getByRole('heading', { level: 1, name: 'Personal expenses' })).toBeVisible()
  await addExpense(page, '3', 'Bus')
  await expect(page.getByRole('main').getByRole('row', { name: /Bus/ })).toBeVisible()
  expect(sent.indexOf('Authenticate')).toBeGreaterThanOrEqual(0)
  expect(sent.indexOf('Authenticate')).toBeLessThan(sent.indexOf('ModifyQuerySet'))
  expect(failed).toEqual([])
  expect(open.size).toBe(1)
})

test('a page opened right after a change works, on one connection', async ({ user: { page } }) => {
  // As if the change made on the page before was answered just as this one
  // was on its way: the server knows of an earlier one than the browser.
  await page.addInitScript(() => {
    document.cookie = `settlr_wrote=${Date.now() + 1000}; path=/`
  })
  const connections: Array<string> = []
  page.on('websocket', (ws) => {
    if (ws.url().includes('/sync')) connections.push(ws.url())
  })
  await page.goto('/personal')
  await addExpense(page, '3', 'Bus')
  await page.goto('/groups')
  await expect(page.getByRole('main').getByRole('heading', { level: 1, name: 'Groups' })).toBeVisible()
  await page.getByRole('main').getByRole('link', { name: /New group|Create/ }).first().click()
  await expect(page).toHaveURL(/groups\/new/)
  expect(connections).toHaveLength(2)
})

test('your groups are in the sidebar from the start', async ({ user: { page } }) => {
  await createGroup(page, 'Lisbon trip', ['Bob'])
  await addExpense(page, '30', 'Tram')
  // The HTML itself, before any script runs.
  const html = await (await page.request.get('/friends')).text()
  const sidebar = html.slice(html.indexOf('aria-label="Main"'), html.indexOf('<main'))
  expect(sidebar).toContain('Lisbon trip')
  expect(sidebar).toContain('You’re owed $15.00')
})

test('signing out in one tab signs the others out', async ({ user: { page } }) => {
  const other = await page.context().newPage()
  await other.goto('/groups')
  await expect(other.getByRole('main').getByRole('heading', { name: 'Groups' })).toBeVisible()

  await page.getByRole('button', { name: 'Account menu' }).first().click()
  await page.getByRole('menuitem', { name: 'Log out' }).click()
  await page.waitForURL((url) => url.pathname === '/')
  await other.waitForURL((url) => url.pathname === '/')
  await expect(other.getByLabel('Email')).toBeVisible()
})

test('a group that doesn’t exist is a real 404', async ({ user: { page } }) => {
  const response = await page.goto('/groups/nope')
  expect(response?.status()).toBe(404)
})

/**
 * Puts a hand on the live connection: `hold()` keeps what the page writes
 * from reaching the server, until `release()` or `refuse()`.
 */
async function holdWrites(page: Page) {
  let holding = false
  let held: Array<{ message: string; ws: WebSocketRoute; server: WebSocketRoute }> = []
  await page.routeWebSocket(/\/api\/.*sync/, (ws) => {
    const server = ws.connectToServer()
    ws.onMessage((message) => {
      if (holding && String(message).includes('"type":"Mutation"')) {
        held.push({ message: String(message), ws, server })
      } else server.send(message)
    })
  })
  return {
    hold: () => (holding = true),
    count: () => held.length,
    release() {
      holding = false
      for (const { message, server } of held) server.send(message)
      held = []
    },
    refuse(reason: string) {
      holding = false
      for (const { message, ws } of held) {
        const { requestId } = JSON.parse(message) as { requestId: number }
        ws.send(
          JSON.stringify({
            type: 'MutationResponse',
            requestId,
            success: false,
            result: 'refused',
            errorData: reason,
            logLines: [],
          }),
        )
      }
      held = []
    },
  }
}

test.describe('adding an expense', () => {
  test('it’s on the page before the server has it', async ({ user: { page } }) => {
    const writes = await holdWrites(page)
    await createGroup(page, 'Lisbon trip', ['Bob'])
    const main = page.getByRole('main')
    const add = main.getByRole('button', { name: 'Add expense' })
    const dialog = page.getByRole('dialog')

    writes.hold()
    await add.click()
    await dialog.getByLabel('Amount').fill('30')
    await dialog.getByLabel('Description').fill('Tram')
    await dialog.getByRole('button', { name: 'Add expense' }).click()
    await expect(dialog).toBeHidden()
    const row = main.getByRole('row', { name: /Tram/ })
    await expect(row).toContainText('$30.00')
    await expect(row).toContainText('$15.00')
    // Nothing to do to it until it's saved.
    await expect(row).toHaveAttribute('aria-busy', 'true')
    await expect(row.getByRole('button')).toHaveCount(0)

    // Another one meanwhile starts from an empty form.
    await add.click()
    await expect(dialog.getByLabel('Description')).toHaveValue('')
    await dialog.getByLabel('Amount').fill('8')
    await dialog.getByLabel('Description').fill('Coffee')
    await dialog.getByRole('button', { name: 'Add expense' }).click()
    await expect(dialog).toBeHidden()
    await expect(main.locator('tr[data-pending]')).toHaveCount(2)
    expect(writes.count()).toBeGreaterThan(0)

    writes.release()
    await saved(page)
    await expect(row.getByRole('button', { name: 'Options for Tram' })).toBeVisible()
    await expect(main.getByRole('row', { name: /Coffee/ })).toBeVisible()
    await page.reload()
    await expect(row).toContainText('$30.00')
  })

  test('if it’s refused, the form is back with what you typed', async ({ user: { page } }) => {
    const writes = await holdWrites(page)
    await page.goto('/personal')
    const main = page.getByRole('main')
    const dialog = page.getByRole('dialog')
    await main.getByRole('button', { name: 'Add expense' }).click()
    await dialog.getByLabel('Amount').fill('4.20')
    await dialog.getByLabel('Description').fill('Bread')
    writes.hold()
    await dialog.getByRole('button', { name: 'Add expense' }).click()
    await expect(dialog).toBeHidden()
    await expect(main.getByRole('row', { name: /Bread/ })).toBeVisible()

    await expect.poll(() => writes.count()).toBe(1)
    writes.refuse('That card doesn’t exist.')
    await expect(page.getByText('“Bread” wasn’t added')).toBeVisible()
    await expect(dialog.getByText('That card doesn’t exist.')).toBeVisible()
    await expect(dialog.getByLabel('Amount')).toHaveValue('4.20')
    await expect(dialog.getByLabel('Description')).toHaveValue('Bread')
    await expect(page.locator('tr[data-pending]')).toHaveCount(0)

    // And from there it can be sent again.
    await dialog.getByRole('button', { name: 'Add expense' }).click()
    await expect(dialog).toBeHidden()
    await saved(page)
    await expect(main.getByRole('row', { name: /Bread/ })).toHaveCount(1)
  })

  test('pressing Ctrl+Enter twice adds it once', async ({ user: { page, email } }) => {
    givePro(email)
    const writes = await holdWrites(page)
    await page.goto('/personal')
    const main = page.getByRole('main')
    const dialog = page.getByRole('dialog')
    /** Faster than the page can react to the first. */
    const twice = () =>
      dialog.getByLabel('Description').evaluate((input) => {
        const press = () =>
          input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }))
        press()
        press()
        // And once more while the dialog is closing.
        setTimeout(press, 50)
      })

    await main.getByRole('button', { name: 'Add expense' }).click()
    await dialog.getByLabel('Amount').fill('4.20')
    await dialog.getByLabel('Description').fill('Bread')
    writes.hold()
    await twice()
    await expect(dialog).toBeHidden()
    await page.waitForTimeout(500)
    expect(writes.count()).toBe(1)
    writes.release()
    await saved(page)
    await expect(main.getByRole('row', { name: /Bread/ })).toHaveCount(1)

    // The same where the form waits for the answer: a repeating one.
    await main.getByRole('button', { name: 'Add expense' }).click()
    await dialog.getByLabel('Amount').fill('10')
    await dialog.getByLabel('Description').fill('Rent')
    await dialog.getByRole('button', { name: /^Repeat/ }).click()
    await page.getByRole('menuitemradio', { name: 'Every month' }).click()
    writes.hold()
    await twice()
    await page.waitForTimeout(500)
    expect(writes.count()).toBe(1)
    // Refused, it can be sent again.
    writes.refuse('Not today.')
    await expect(dialog.getByText('Not today.')).toBeVisible()
    await dialog.getByRole('button', { name: 'Add expense' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByText('Repeating expense set up')).toBeVisible()
  })

  test('the form is there at the first click', async ({ user: { page } }) => {
    // It's loaded ahead, along with the other pages: wait for the last of it.
    let lastRequest = Date.now()
    page.on('request', () => (lastRequest = Date.now()))
    const ahead = loadedAhead(page, '/budget')
    await page.goto('/personal')
    await ahead
    await expect.poll(() => Date.now() - lastRequest).toBeGreaterThan(1500)

    // From here on no script loads, so what opens was there already.
    await page.route('**/*.js', (route) => route.abort())
    await page.getByRole('main').getByRole('button', { name: 'Add expense' }).click()
    await expect(page.getByRole('dialog').getByLabel('Amount')).toBeVisible()
  })
})

// Convex asks for a new token before the page's runs out, which can be the
// moment a laptop wakes up, before it's back online.
test.describe('renewing the sign-in', () => {
  /** On `/groups`, with one group, ready to be told that its token ran out. */
  async function ready(page: Page) {
    await createGroup(page, 'Goa Trip', ['Priya'])
    let socket: WebSocketRoute | undefined
    await page.routeWebSocket(/\/api\/.*sync/, (ws) => {
      const server = ws.connectToServer()
      ws.onMessage((message) => {
        server.send(message)
        if (String(message).includes('"type":"ModifyQuerySet"')) socket = ws
      })
    })
    await page.goto('/groups')
    await expect.poll(() => socket).toBeTruthy()
    // As soon as the page's own token is confirmed.
    await page.waitForTimeout(1500)
    return () =>
      socket!.send(JSON.stringify({ type: 'AuthError', error: 'Token expired', baseVersion: 1, authUpdateAttempted: false }))
  }

  test('without a connection, it waits for one and carries on', async ({ user: { page } }) => {
    const expire = await ready(page)
    let offline = true
    let asked = 0
    await page.route('**/api/auth/convex/token', (route) => {
      if (!offline) return route.continue()
      asked++
      return route.abort('internetdisconnected')
    })
    expire()
    await expect.poll(() => asked).toBeGreaterThan(0)
    await page.waitForTimeout(1500)
    await expect(page.getByRole('main').getByText('Goa Trip')).toBeVisible()

    offline = false
    await page.getByRole('main').getByRole('link', { name: /Goa Trip/ }).first().click()
    await addExpense(page, '900', 'Dinner')
    await expect(page.getByRole('main').getByText('Dinner')).toBeVisible()
  })

  test('once the session has ended, every tab goes to the sign-in page', async ({ user: { page } }) => {
    const other = await page.context().newPage()
    await other.goto('/friends')
    await expect(other.getByRole('main').getByText('Friends').first()).toBeVisible()
    const expire = await ready(page)
    await page.route('**/api/auth/convex/token', (route) => route.fulfill({ status: 401, json: { code: 'UNAUTHORIZED' } }))
    expire()
    await expect(page.getByLabel('Email')).toBeVisible()
    await expect(page).toHaveURL(/\/$/)
    await expect(other).toHaveURL(/\/$/)
    // Nothing of it is left to get back in with.
    await page.goto('/groups')
    await expect(page.getByLabel('Email')).toBeVisible()
  })
})
