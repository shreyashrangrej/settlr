import { addExpense, createGroup, expect, test, uniqueEmail } from './fixtures'
import { givePro, signInCode } from './admin'

// Settlr Pro. Splitting stays free; the extras point to /pro until the
// account has Pro, and then just work. (The test backend has no Dodo keys,
// so Pro is given with the backend's complimentary grant; checkout itself
// is covered by the backend tests and the preview deployment.)

test('the landing page shows Free, Pro monthly and Pro yearly, and the Pro buttons lead to checkout', async ({ page }) => {
  await page.goto('/')
  const main = page.getByRole('main')
  const pricing = main.getByRole('region', { name: 'Free to split. Pro for the extras.' })
  await expect(pricing).toBeVisible()

  // Three plans, with the yearly one marked as the best value.
  const free = pricing.getByRole('article', { name: 'Free', exact: true })
  const monthly = pricing.getByRole('article', { name: 'Pro monthly', exact: true })
  const yearly = pricing.getByRole('article', { name: 'Pro yearly', exact: true })
  await expect(free.getByText('₹0', { exact: true })).toBeVisible()
  await expect(free.getByText('Unlimited expenses, groups and friends')).toBeVisible()
  await expect(monthly.getByText('₹99', { exact: true })).toBeVisible()
  await expect(yearly.getByText('₹799', { exact: true })).toBeVisible()
  await expect(yearly.getByText('Best value · save 33%')).toBeVisible()
  await expect(yearly.getByText('About ₹67 a month, billed once a year')).toBeVisible()

  // The comparison table: free has a little AI, Pro has the rest.
  const table = pricing.getByRole('table', { name: 'What Free and Pro include' })
  const ai = table.getByRole('row', { name: /AI assistant messages/ })
  await expect(ai.getByRole('cell')).toHaveText(['10 a month', 'Up to 100 a day'])
  const recurring = table.getByRole('row', { name: /Recurring expenses/ })
  await expect(recurring.getByRole('cell')).toHaveText(['Not included', 'Included'])

  // "Get Pro yearly" goes to the sign-in form, then on to Pro with yearly picked.
  await yearly.getByRole('link', { name: 'Get Pro yearly' }).click()
  await expect(main.getByRole('status').filter({ hasText: 'Settlr Pro yearly' })).toBeVisible()
  const email = uniqueEmail('yearly')
  await main.getByLabel('Email').fill(email)
  await main.getByRole('button', { name: 'Email me a code' }).click()
  let code: string | null = null
  await expect.poll(() => (code = signInCode(email))).not.toBeNull()
  await main.getByLabel('One-time code').fill(code!)
  await page.waitForURL('**/pro?interval=year')
  await page.getByLabel('Full name').fill('Yara Test')
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(main.getByRole('heading', { name: 'Settlr Pro', level: 1 })).toBeVisible()
  await expect(main.getByRole('tab', { name: 'Yearly' })).toHaveAttribute('aria-selected', 'true')
  await expect(main.getByRole('button', { name: 'Upgrade to Pro, ₹799 a year' })).toBeVisible()

  // Signed in, the monthly link goes straight to Pro with monthly picked.
  await page.goto('/?plan=month')
  await page.waitForURL('**/pro?interval=month')
  await expect(main.getByRole('button', { name: 'Upgrade to Pro, ₹99 a month' })).toBeVisible()
})

test('on Free, Pro features point to the upgrade page', async ({ user: { page } }) => {
  const main = page.getByRole('main')

  // Splitting has no cap: a group with a few expenses is all free.
  await createGroup(page, 'Flat', ['Bob'])
  await addExpense(page, '30', 'Groceries')
  await addExpense(page, '12', 'Milk')
  await expect(main.getByText('Groceries')).toBeVisible()

  // Group insights show what Pro adds instead.
  await main.getByRole('link', { name: 'Insights' }).click()
  await expect(main.getByText('come with Settlr Pro')).toBeVisible()

  // Setting up a repeating expense is refused with an Upgrade button.
  await page.goto('/recurring')
  await main.getByRole('button', { name: 'New personal repeat' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Description').fill('Rent')
  await dialog.getByLabel('Amount').fill('500')
  await dialog.getByRole('button', { name: 'Set it up' }).click()
  await expect(dialog.getByText('Recurring expenses are part of Settlr Pro.')).toBeVisible()
  const toast = page.locator('[data-sonner-toast]').filter({ hasText: 'Settlr Pro' })
  await toast.getByRole('button', { name: 'Upgrade' }).click()
  await page.waitForURL('**/pro')

  // The Pro page: Free is your plan, with this month's AI allowance.
  await expect(main.getByRole('heading', { name: 'Settlr Pro', level: 1 })).toBeVisible()
  await expect(main.getByText('Your plan')).toBeVisible()
  await expect(main.getByText('Your free AI this month')).toBeVisible()
  await expect(main.getByText('0 of 10')).toBeVisible()
  // No Dodo keys on the test backend, so checkout is off and says so.
  await expect(main.getByRole('button', { name: /Upgrade to Pro/ })).toBeDisabled()
  await expect(main.getByText('Payments aren’t set up on this server yet.')).toBeVisible()
  await main.getByRole('tab', { name: 'Monthly' }).click()
  await expect(main.getByRole('button', { name: 'Upgrade to Pro, ₹99 a month' })).toBeVisible()

  // Accent colours are locked in Settings; the theme isn't.
  await page.goto('/settings')
  const accents = main.getByRole('radiogroup', { name: 'Accent colour' })
  await expect(accents.getByRole('radio').nth(1)).toBeDisabled()
  await expect(main.getByText('Accent colours, base tones, fonts and the frame style come with Settlr Pro.')).toBeVisible()
  await expect(main.getByRole('tab', { name: 'Dark' })).toBeEnabled()
})

test('with Pro, the extras work', async ({ user: { page, email } }) => {
  givePro(email)
  const main = page.getByRole('main')

  await page.goto('/pro')
  await expect(main.getByText('You’re on Settlr Pro')).toBeVisible()
  await expect(main.getByText('Given to you by the Settlr team.')).toBeVisible()
  await expect(main.getByRole('button', { name: /Upgrade to Pro/ })).toHaveCount(0)
  // Pro is marked as your plan, with nothing to buy.
  const proPlan = main.getByRole('region', { name: 'Pro' })
  await expect(proPlan.getByText('Your plan')).toBeVisible()
  await expect(proPlan.getByRole('button', { name: 'Your current plan' })).toBeDisabled()
  await expect(main.getByRole('region', { name: 'Free' }).getByRole('button', { name: 'Included in Pro' })).toBeDisabled()
  await expect(page.getByRole('link', { name: 'Settlr Pro' }).first()).toBeVisible()

  // A repeating expense is set up.
  await page.goto('/recurring')
  await main.getByRole('button', { name: 'New personal repeat' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Description').fill('Rent')
  await dialog.getByLabel('Amount').fill('500')
  await dialog.getByRole('button', { name: 'Set it up' }).click()
  await expect(dialog).toBeHidden()
  await expect(main.getByText('Rent', { exact: true })).toBeVisible()

  // Group insights show.
  await createGroup(page, 'Trip', ['Bob'])
  await addExpense(page, '40', 'Taxi')
  await main.getByRole('link', { name: 'Insights' }).click()
  await expect(main.getByText('Paid vs. share')).toBeVisible()

  // Accent colours can be picked.
  await page.goto('/settings')
  const accents = main.getByRole('radiogroup', { name: 'Accent colour' })
  await accents.getByRole('radio').nth(1).click()
  await expect(page.locator('html')).toHaveAttribute('data-accent', /.+/)
  // And base tones.
  await main.getByRole('radiogroup', { name: 'Base tone' }).getByRole('radio', { name: 'Cool' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-tone', 'cool')

  // Taking Pro back leaves what was made, and resets the accent and tone.
  givePro(email, false)
  await page.goto('/recurring')
  await expect(main.getByText('Rent', { exact: true })).toBeVisible()
  await expect(page.locator('html')).not.toHaveAttribute('data-accent')
  await expect(page.locator('html')).not.toHaveAttribute('data-tone')
})
