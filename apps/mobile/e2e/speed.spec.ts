import type { Page, WebSocketRoute } from '@playwright/test'

import {
  actingAs,
  button,
  createGroup,
  expect,
  fillExpense,
  openTab,
  saved,
  seen,
  signInFromWelcome,
  test,
  uniqueEmail,
} from './fixtures'

// What keeps the app quick, checked by what's on screen before the server
// has answered rather than by a stopwatch.

/**
 * Puts a hand on the live connection. `hold()` keeps what the app writes
 * from reaching the server, until `release()` or `refuse()`; after `cut()`
 * the app can't connect at all the next time it opens.
 */
async function connection(page: Page) {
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
  // It takes hold of connections opened from now on.
  await page.reload()
  await expect(button(page, 'Profile and settings')).toBeVisible()
  return {
    // Nothing listens there. (A routed socket always counts as connected.)
    cut: () =>
      page.addInitScript(() => {
        const Real = window.WebSocket
        window.WebSocket = class extends Real {
          constructor() {
            super('ws://127.0.0.1:3399')
          }
        }
      }),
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
          JSON.stringify({ type: 'MutationResponse', requestId, success: false, result: 'refused', errorData: reason, logLines: [] }),
        )
      }
      held = []
    },
  }
}

test('a new expense is in the list before the server has it', async ({ user: { page } }) => {
  const live = await connection(page)
  await createGroup(page, 'Goa Trip', ['Priya', 'Rohan'])
  await expect(seen(page, 'No expenses yet')).toBeVisible()

  live.hold()
  await button(page, 'Add expense to Goa Trip').click()
  await fillExpense(page, '900', 'Dinner at Thalassa')
  await expect(seen(page, '₹300 each · 3 people · you lend ₹600')).toBeVisible()
  await button(page, 'Add expense').click()
  await expect(seen(page, 'New expense', true)).toBeHidden()
  await expect(seen(page, 'You paid ₹900 · 3 people')).toBeVisible()
  await expect(seen(page, 'Expense added to Goa Trip')).toBeVisible()
  await expect.poll(() => live.count()).toBeGreaterThan(0)

  // It can't be opened until it's saved.
  await seen(page, 'Dinner at Thalassa').click()
  await expect(page).toHaveURL(/\/groups\/[^/]+$/)
  await expect(seen(page, 'Still saving “Dinner at Thalassa”. Keep Settlr open.')).toBeVisible()

  live.release()
  await saved(page)
  await seen(page, 'Dinner at Thalassa').click()
  await expect(page.getByRole('heading', { name: 'Dinner at Thalassa' })).toBeVisible()
})

test('an expense the server refuses comes back with what you typed', async ({ user: { page } }) => {
  const live = await connection(page)
  await createGroup(page, 'Flat 4B', ['Ira'])
  await expect(seen(page, 'No expenses yet')).toBeVisible()

  await button(page, 'Add expense to Flat 4B').click()
  await fillExpense(page, '300', 'Groceries for the flat')
  live.hold()
  await button(page, 'Add expense').click()
  await expect(seen(page, 'You paid ₹300 · 2 people')).toBeVisible()

  await expect.poll(() => live.count()).toBeGreaterThan(0)
  live.refuse('This group is archived.')
  await expect(seen(page, '“Groceries for the flat” wasn’t added')).toBeVisible()
  await expect(seen(page, 'This group is archived.')).toBeVisible()
  await expect(page.getByLabel('Description').filter({ visible: true })).toHaveValue('Groceries for the flat')
  await expect(page.getByLabel('Amount ₹300').filter({ visible: true })).toBeVisible()
  await expect(button(page, 'Where it goes: Flat 4B')).toBeVisible()
  // The guess is off the page behind it.
  await expect(page.getByText('You paid ₹300 · 2 people')).toHaveCount(0)

  // And from there it can be sent again.
  await button(page, 'Add expense').click()
  await expect(seen(page, 'New expense', true)).toBeHidden()
  await expect(seen(page, 'You paid ₹300 · 2 people')).toBeVisible()
  await saved(page)
})

test('pressing Add twice adds it once', async ({ user: { page } }) => {
  // Without animations nothing covers the button while the sheet goes.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const live = await connection(page)
  await createGroup(page, 'Goa Trip', ['Priya', 'Rohan'])
  await button(page, 'Add expense to Goa Trip').click()
  await fillExpense(page, '900', 'Dinner at Thalassa')
  live.hold()
  await button(page, 'Add expense').evaluate((add: HTMLElement) => {
    add.click()
    add.click()
  })
  await expect(seen(page, 'You paid ₹900 · 3 people')).toBeVisible()
  await page.waitForTimeout(500)
  expect(live.count()).toBe(1)
  // It went back one page, not two.
  await expect(page).toHaveURL(/\/groups\/[^/]+$/)
  live.release()
  await saved(page)
})

test('an expense refused because its group is gone doesn’t turn into a personal one', async ({
  user: { page, email },
  request,
}) => {
  const live = await connection(page)
  await createGroup(page, 'Flat 4B', ['Ira'])
  const groupId = new URL(page.url()).pathname.split('/').at(-1)
  await button(page, 'Add expense to Flat 4B').click()
  await fillExpense(page, '300', 'Groceries')
  live.hold()
  await button(page, 'Add expense').click()
  await expect.poll(() => live.count()).toBe(1)

  // Deleted on another device before this one's expense got there.
  await (await actingAs(request, email))('groups:remove', { groupId })
  live.release()
  await expect(seen(page, '“Groceries” wasn’t added')).toBeVisible()
  await expect(seen(page, 'That group doesn’t exist.')).toBeVisible()
  await expect(button(page, 'Where it goes: Group')).toBeVisible()
  await button(page, 'Add expense').click()
  await expect(seen(page, 'You can’t add to this group any more. Pick another place for it.')).toBeVisible()

  // Only if you say so.
  await button(page, 'Where it goes: Group').click()
  await seen(page, 'Personal', true).click()
  await expect(button(page, 'Where it goes: Personal')).toBeVisible()
  await button(page, 'Add expense').click()
  await expect(seen(page, 'New expense', true)).toBeHidden()
  await saved(page)
})

test('the app opens on your last known balances, and signing out takes them off the phone', async ({ user: { page } }) => {
  const live = await connection(page)
  const kept = () => page.evaluate(() => localStorage.getItem('settlr_last_seen'))
  await createGroup(page, 'Goa Trip', ['Priya', 'Rohan'])
  await button(page, 'Add expense to Goa Trip').click()
  await fillExpense(page, '900', 'Dinner at Thalassa')
  await button(page, 'Add expense').click()
  await saved(page)
  await button(page, 'Back to groups').click()
  await openTab(page, 'Home')
  await expect(page.getByLabel('Overall, you’re owed ₹600')).toBeVisible()
  await expect.poll(kept).toContain('"myNetCents":60000')

  // Opened again with no server to ask.
  await live.cut()
  await page.goto('/')
  await expect(page.getByLabel('Overall, you’re owed ₹600')).toBeVisible()
  await expect(seen(page, 'Goa Trip')).toBeVisible()
  await expect(seen(page, 'Dinner at Thalassa')).toBeVisible()
  // It says so when there's no connection for a while.
  await expect(seen(page, 'Offline · last known balances')).toBeVisible()
  await openTab(page, 'Groups')
  await expect(seen(page, 'Goa Trip')).toBeVisible()

  await openTab(page, 'Home')
  await button(page, 'Profile and settings').click()
  await button(page, 'Sign out').click()
  await page.getByRole('alert').getByRole('button', { name: 'Sign out' }).click()
  await expect(button(page, 'Continue with email')).toBeVisible()
  expect(await kept()).toBeNull()
})

// The live connection and the sign-in can come back in either order.
for (const first of ['connection', 'sign-in'] as const) {
  test(`opened without a connection, the app carries on once there is one (the ${first} first)`, async ({
    user: { page },
  }) => {
    await createGroup(page, 'Goa Trip', ['Priya', 'Rohan'])
    await button(page, 'Back to groups').click()
    await openTab(page, 'Home')
    await expect.poll(() => page.evaluate(() => localStorage.getItem('settlr_last_seen'))).toContain('Goa Trip')

    let offline = true
    await page.route('**/api/auth/convex/token', (route) => (offline ? route.abort('internetdisconnected') : route.continue()))
    await page.addInitScript(() => {
      const Real = window.WebSocket
      window.WebSocket = class extends Real {
        constructor(url: string | URL, protocols?: string | Array<string>) {
          // Nothing listens on the first one.
          super('offline' in window ? 'ws://127.0.0.1:3399' : url, protocols)
        }
      }
      Object.assign(window, { offline: true })
    })
    await page.goto('/')
    await expect(seen(page, 'Offline · last known balances')).toBeVisible()

    const reconnect = () => page.evaluate(() => Reflect.deleteProperty(window, 'offline'))
    if (first === 'connection') await reconnect()
    else offline = false
    // Time enough for a few more tries at it: what's there stays meanwhile.
    await page.waitForTimeout(6000)
    await expect(seen(page, 'Offline · last known balances')).toBeVisible()
    await expect(seen(page, 'Nobody owes anybody right now.')).toBeVisible()
    if (first === 'connection') offline = false
    else await reconnect()
    await expect(seen(page, 'Offline · last known balances')).toBeHidden({ timeout: 30_000 })
    // Live again, and still signed in.
    await openTab(page, 'Groups')
    await seen(page, 'Goa Trip').click()
    await button(page, 'Add expense to Goa Trip').click()
    await fillExpense(page, '900', 'Dinner at Thalassa')
    await button(page, 'Add expense').click()
    await expect(seen(page, 'You paid ₹900 · 3 people')).toBeVisible()
    await saved(page)
  })
}

/** Notes whenever `pattern` is on screen from now on, however briefly. */
async function watchFor(page: Page, pattern: string) {
  const watch = await page.evaluateHandle((source) => {
    const shown: Array<string> = []
    const look = () => {
      const text = document.body.innerText
      if (new RegExp(source).test(text)) shown.push(text)
    }
    look()
    new MutationObserver(look).observe(document.body, { childList: true, subtree: true, characterData: true })
    return shown
  }, pattern)
  return () => watch.jsonValue()
}

test('a session that has ended goes to Welcome, and the next one starts afresh', async ({ user: { page, email } }) => {
  let socket: WebSocketRoute | undefined
  await page.routeWebSocket(/\/api\/.*sync/, (ws) => {
    socket = ws
    ws.connectToServer()
  })
  /** Signed out from another device; then the token here runs out. */
  async function end() {
    // Not while the token is still being confirmed.
    await page.waitForTimeout(3000)
    await page.context().clearCookies()
    socket!.send(JSON.stringify({ type: 'AuthError', error: 'Token expired', baseVersion: 9, authUpdateAttempted: false }))
    await expect(button(page, 'Continue with email')).toBeVisible()
  }
  await page.goto('/')
  await createGroup(page, 'Goa Trip', ['Priya'])
  await end()

  // The same person again, without opening the app afresh: it's live.
  await signInFromWelcome(page, email)
  await openTab(page, 'Groups')
  await seen(page, 'Goa Trip').click()
  await button(page, 'Add expense to Goa Trip').click()
  await fillExpense(page, '900', 'Dinner at Thalassa')
  await button(page, 'Add expense').click()
  await expect(seen(page, 'You paid ₹900 · 2 people')).toBeVisible()
  await saved(page)
  await end()

  // Someone else on the same phone sees nothing of it, not for a moment.
  const shown = await watchFor(page, 'Goa Trip|Thalassa|₹450')
  await signInFromWelcome(page, uniqueEmail('bob'))
  await openTab(page, 'Groups')
  await expect(seen(page, 'No groups yet')).toBeVisible()
  await createGroup(page, 'Flat 4B', ['Ira'])
  await expect.poll(() => page.evaluate(() => localStorage.getItem('settlr_last_seen'))).toContain('Flat 4B')
  expect(await page.evaluate(() => localStorage.getItem('settlr_last_seen'))).not.toContain('Goa Trip')
  expect(await shown()).toEqual([])
})

test('signing out says so when an expense isn’t saved yet', async ({ user: { page } }) => {
  const live = await connection(page)
  const alert = page.getByRole('alert')
  await button(page, 'Profile and settings').click()
  await button(page, 'Sign out').click()
  await expect(alert.getByText('You can sign back in with a code sent to your email.')).toBeVisible()
  await alert.getByRole('button', { name: 'Cancel' }).click()
  await button(page, 'Back').click()

  await openTab(page, 'Spending')
  await button(page, 'Add expense').click()
  await fillExpense(page, '80', 'Auto')
  live.hold()
  await button(page, 'Add expense').click()
  await expect.poll(() => live.count()).toBe(1)
  await openTab(page, 'Home')
  await button(page, 'Profile and settings').click()
  await button(page, 'Sign out').click()
  await expect(alert.getByText('Something you added isn’t saved yet and would be lost.')).toBeVisible()
  await alert.getByRole('button', { name: 'Sign out' }).click()
  await expect(button(page, 'Continue with email')).toBeVisible()

  // Nor does the reminder to keep the app open come after that.
  const shown = await watchFor(page, 'Still saving')
  await page.waitForTimeout(6000)
  expect(await shown()).toEqual([])
})

test('a long list draws the rows around the ones on screen, and keeps its place as it grows', async ({
  user: { page, email },
  request,
}) => {
  const COUNT = 150
  const add = await actingAs(request, email)
  const date = await page.evaluate(() => new Date().toLocaleDateString('en-CA'))
  for (let i = 0; i < COUNT; i += 10) {
    await Promise.all(
      Array.from({ length: 10 }, (_, j) =>
        add('personal:add', { description: `Stop ${i + j}`, amountCents: 1000, currency: 'INR', category: 'other', date }),
      ),
    )
  }
  await openTab(page, 'Spending')
  await expect(seen(page, `${COUNT} expenses`)).toBeVisible()
  const rows = page.getByText(/^Stop \d+$/).filter({ visible: true })
  const more = button(page, 'Show more')

  for (let shown = 30; shown < COUNT; shown += 30) {
    await more.scrollIntoViewIfNeeded()
    // Rows are drawn as you get to them: wait for the one right above the button.
    await expect
      .poll(async () => {
        const [row, below] = [await rows.last().boundingBox(), await more.boundingBox()]
        return row && below ? below.y - row.y : Infinity
      })
      .toBeLessThan(120)
    const last = await rows.last().innerText()
    await more.click()
    // The list goes on below the row that was its last, still on screen.
    await expect(rows.last()).not.toHaveText(last)
    await expect(page.getByText(last, { exact: true })).toBeInViewport()
  }
  await expect(more).toBeHidden()
  // The row can be replaced on the way there: rows come and go as you scroll.
  await expect(() => rows.last().scrollIntoViewIfNeeded({ timeout: 1000 })).toPass()
  expect(await rows.count()).toBeLessThan(80)

  // Back at the top, the first ones are there again.
  await page.getByRole('heading', { name: 'Spending' }).scrollIntoViewIfNeeded()
  await expect(button(page, 'Budget')).toBeInViewport()
})
