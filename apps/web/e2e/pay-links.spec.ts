import { addExpense, createGroup, expect, test } from './fixtures'

// "Request on WhatsApp": a pay link the person owed sends, which the
// payer opens without signing in, and "I've paid" for them to confirm.
test('a pay link is paid from outside Settlr and confirmed in the group', async ({ user, browser }) => {
  const { page } = user
  await createGroup(page, 'Pay link trip', ['Bob'])
  await addExpense(page, '90', 'Dinner')

  const main = page.getByRole('main')
  await main.getByRole('button', { name: /^Request .*45\.00 from Bob$/ }).click()
  const dialog = page.getByRole('dialog')
  const message = dialog.getByLabel('Message')
  await expect(message).toHaveValue(/Hi Bob! For Pay link trip you owe me .*45\.00\./)
  await expect(dialog.getByRole('link', { name: 'Send on WhatsApp' })).toHaveAttribute(
    'href',
    /^https:\/\/wa\.me\/\?text=Hi%20Bob/,
  )
  const url = (await message.inputValue()).match(/https?:\/\/\S+\/pay\/\w+/)![0]
  await page.keyboard.press('Escape')

  // Bob isn't on Settlr: a fresh browser, signed out.
  const context = await browser.newContext()
  const bob = await context.newPage()
  await bob.goto(url)
  await expect(bob.getByRole('heading', { name: /45\.00/ })).toBeVisible()
  await expect(bob.getByText('Dinner')).toBeVisible()
  await bob.getByRole('button', { name: 'I’ve paid' }).click()
  await expect(bob.getByRole('status')).toContainText('You said you’ve paid')
  await context.close()

  // The payment waits for the person owed to confirm it.
  await expect(main.getByText('Did you get it?')).toBeVisible()
  await main.getByRole('button', { name: 'Got it' }).click()
  await expect(main.getByText('Everyone is square.')).toBeVisible()
})

test('the settle-up plan can be shared on WhatsApp', async ({ user }) => {
  const { page } = user
  await createGroup(page, 'Plan trip', ['Bob'])
  await addExpense(page, '20', 'Taxi')
  await expect(page.getByRole('main').getByRole('link', { name: 'Share plan on WhatsApp' })).toHaveAttribute(
    'href',
    /Plan%20trip%3A%20to%20settle%20up%0A%E2%80%A2%20Bob%20%E2%86%92/,
  )
})

test('a pay link that doesn’t exist says so', async ({ page }) => {
  await page.goto('/pay/00000000000000000000000000000000')
  await expect(page.getByText('This link doesn’t work')).toBeVisible()
})

test('a group’s read-only share link opens signed out', async ({ user, browser }) => {
  const { page } = user
  await createGroup(page, 'Shared trip', ['Bob'])
  await page.getByRole('main').getByRole('button', { name: 'More group actions' }).click()
  await page.getByRole('menuitem', { name: 'Invite and share links' }).click()
  const dialog = page.getByRole('dialog')
  // The second link is the read-only one.
  await dialog.getByRole('button', { name: 'Turn on' }).nth(1).click()
  const link = dialog.getByLabel('Read-only link')
  await expect(link).toHaveValue(/\/share\/\w+/)
  const url = await link.inputValue()

  const context = await browser.newContext()
  const guest = await context.newPage()
  await guest.goto(url)
  await expect(guest.getByRole('heading', { name: 'Shared trip' })).toBeVisible()
  await context.close()
})
