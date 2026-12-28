import { test as base, expect, type APIRequestContext, type Locator, type Page } from '@playwright/test'

import { signInCode } from '../../web/e2e/admin'
import { E2E } from '../../web/e2e/state.mjs'

export { expect }

let counter = 0

/** A unique address per call, so tests never share an account. */
export function uniqueEmail(name: string) {
  // Two workers can get here in the same millisecond, so their number is in it.
  const worker = process.env.TEST_WORKER_INDEX ?? '0'
  return `${name.toLowerCase()}-m${Date.now().toString(36)}w${worker}c${counter++}@example.com`
}

/** Signs in (or up) through Welcome → email → code, and waits for Home. */
export async function signIn(page: Page, email: string) {
  await page.goto('/')
  await signInFromWelcome(page, email)
}

/** `signIn` without opening the app afresh, as after signing out. `home: false` when a link waits to open instead. */
export async function signInFromWelcome(page: Page, email: string, home = true) {
  await button(page, 'Continue with email').click()
  await page.getByLabel('Email').fill(email)
  await button(page, 'Send code').click()
  await expect(page.getByRole('heading', { name: 'Check your inbox' })).toBeVisible()
  let code: string | null = null
  await expect.poll(() => (code = signInCode(email)), { message: `a sign-in code for ${email}` }).not.toBeNull()
  // Six digits submit by themselves.
  await page.getByRole('textbox', { name: 'One-time code' }).fill(code!)
  if (home) await expect(button(page, 'Profile and settings')).toBeVisible()
}

type Fixtures = {
  /** `page`, signed in as a fresh account. */
  user: { page: Page; email: string }
}

export const test = base.extend<Fixtures>({
  user: async ({ page }, use) => {
    const email = uniqueEmail('alice')
    await signIn(page, email)
    await use({ page, email })
  },
})

/**
 * Opens a tab of the bottom bar and waits until it's the one in front.
 * Until then the tab being left is still live, and a button both have (a new
 * account's Home has its own "Add a friend") could be picked from it, then
 * go inert under Playwright and time the test out.
 */
export async function openTab(page: Page, name: Tab) {
  await page.getByRole('tab', { name }).click()
  const front = (tab: Tab) => tabMark(page, tab).and(live(page)).filter({ visible: true })
  await expect(front(name).first()).toBeVisible()
  for (const other of TABS) if (other !== name) await expect(front(other)).toHaveCount(0)
}

const TABS = ['Home', 'Groups', 'Friends', 'Spending'] as const
type Tab = (typeof TABS)[number]

/** Something only that tab's screen shows: Home's heading is the time of day, the others are headed with their name. */
function tabMark(page: Page, tab: Tab) {
  if (tab === 'Home') return page.getByRole('button', { name: 'Ask the assistant or add an expense' })
  return page.getByRole('heading', { name: tab, exact: true, level: 1 })
}

/** Taps amount keys on Add expense's keypad: "12.5" → 1, 2, ., 5. */
export async function typeAmount(page: Page, amount: string) {
  for (const key of amount) {
    await page.getByRole('button', { name: key === '.' ? 'Decimal point' : key, exact: true }).click()
  }
}

/** Drags Slide to record all the way across. */
export async function slide(page: Page, track: Locator) {
  // Wait for the sheet to finish rising: a trial click waits until the
  // track stops moving, without pressing it.
  await track.click({ trial: true })
  const box = (await track.boundingBox())!
  const y = box.y + box.height / 2
  await page.mouse.move(box.x + 33, y)
  await page.mouse.down()
  for (let i = 1; i <= 12; i++) await page.mouse.move(box.x + 33 + ((box.width - 40) * i) / 12, y)
  await page.mouse.up()
}

/** Creates a group from the Groups tab and waits for its page. */
export async function createGroup(page: Page, name: string, members: Array<string>) {
  await openTab(page, 'Groups')
  await button(page, 'New group').click()
  await page.getByLabel('Group name').fill(name)
  for (const member of members) {
    await page.getByLabel('Add a member').fill(member)
    await button(page, 'Add').click()
  }
  await button(page, 'Create group').click()
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
}

/** On Add expense: the amount, what it was for, then Add. */
export async function fillExpense(page: Page, amount: string, description: string) {
  await typeAmount(page, amount)
  await page.getByLabel('Description').fill(description)
}

/** Waits until what was just added is saved: until then its row is dimmed and can't be opened. */
export async function saved(page: Page) {
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0)
}

// The screens behind the one in front stay in the page on the web: pushed
// ones hidden, other tabs `inert`. These find things in front only.
const live = (page: Page) => page.locator(':not([inert], [inert] *)')

/** Text on the screen in front. */
export function seen(page: Page, text: string | RegExp, exact = false) {
  return page.getByText(text, { exact }).and(live(page)).filter({ visible: true }).first()
}

/** A button on the screen in front, by its exact name. */
export function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true }).and(live(page)).filter({ visible: true }).first()
}

/**
 * Calls a Convex mutation as the account `email` (signed in afresh over
 * Better Auth's HTTP API), for setting up things this app can't make
 * itself, like custom categories (made on the web).
 */
export async function mutationAs(
  request: APIRequestContext,
  email: string,
  path: string,
  args: Record<string, unknown>,
) {
  return (await actingAs(request, email))(path, args)
}

/** `mutationAs` for several calls (queries too): signs in once and returns the function that makes them. */
export async function actingAs(request: APIRequestContext, email: string) {
  const origin = 'http://localhost:3200'
  const headers = { origin, 'content-type': 'application/json' }
  const sent = await request.post(`${origin}/api/auth/email-otp/send-verification-otp`, {
    headers,
    data: { email, type: 'sign-in' },
  })
  expect(sent.ok()).toBe(true)
  let code: string | null = null
  await expect.poll(() => (code = signInCode(email))).not.toBeNull()
  const signedIn = await request.post(`${origin}/api/auth/sign-in/email-otp`, {
    headers,
    data: { email, otp: code },
  })
  expect(signedIn.ok()).toBe(true)
  // Busy machines sometimes refuse the first token.
  let token = ''
  await expect(async () => {
    const answer = await request.get(`${origin}/api/auth/convex/token`, { headers: { origin } })
    expect(answer.status()).toBe(200)
    token = ((await answer.json()) as { token: string }).token
  }).toPass({ timeout: 15_000 })
  return async (path: string, args: Record<string, unknown>, kind: 'mutation' | 'query' = 'mutation') => {
    const result = await request.post(`${E2E.convexUrl}/api/${kind}`, {
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      data: { path, args, format: 'json' },
    })
    const body = (await result.json()) as { status: string; value?: unknown; errorMessage?: string }
    expect(body.errorMessage ?? null).toBeNull()
    expect(body.status, JSON.stringify(body)).toBe('success')
    return body.value
  }
}
