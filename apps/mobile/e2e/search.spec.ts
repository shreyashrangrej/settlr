import { button, createGroup, expect, fillExpense, seen, test } from './fixtures'

// Search, from the button on each tab: finds an expense and a group,
// opens them, remembers what was searched and hands questions to the
// assistant.
test('search finds an expense and a group, and opens them', async ({ user: { page } }) => {
  await createGroup(page, 'Goa Trip', ['Priya', 'Rohan'])
  await button(page, 'Add expense to Goa Trip').click()
  await fillExpense(page, '750', 'Taxi to the airport')
  await button(page, 'Add expense').click()
  await expect(seen(page, 'Taxi to the airport')).toBeVisible()
  await page.goBack()

  await page.getByRole('tab', { name: 'Home' }).click()
  // Every tab has a Search button: wait until Home is in front, or the
  // Groups tab's (about to go inert) can be the one that gets picked.
  await expect(button(page, 'Notifications')).toBeVisible()
  await button(page, 'Search').click()
  const box = page.getByRole('textbox', { name: 'Search' }).filter({ visible: true })
  await expect(box).toBeFocused()
  // Before typing: the quick actions.
  await expect(button(page, 'New group')).toBeVisible()

  await box.fill('tax air')
  await expect(seen(page, 'Goa Trip · ', false)).toBeVisible()
  await expect(button(page, 'Expenses · 1')).toBeVisible()
  await seen(page, 'Taxi to the airport').click()
  await expect(page.getByRole('heading', { name: 'Taxi to the airport' })).toBeVisible()
  await page.goBack()

  // A member's name finds their group.
  await box.fill('rohan')
  await button(page, 'Goa Trip, group').click()
  await expect(page.getByRole('heading', { name: 'Goa Trip', exact: true })).toBeVisible()
  await page.goBack()

  // Cleared, it lists what was searched; a tap searches it again.
  await button(page, 'Clear search').click()
  await expect(button(page, 'Search for rohan')).toBeVisible()
  await expect(button(page, 'Search for tax air')).toBeVisible()
  await button(page, 'Search for tax air').click()
  await expect(box).toHaveValue('tax air')

  // Nothing found: say so, and offer the assistant, which starts with it.
  await box.fill('how much on taxis')
  await expect(seen(page, 'Nothing matches “how much on taxis”')).toBeVisible()
  await button(page, 'Ask the assistant about “how much on taxis”').click()
  await expect(page.getByRole('textbox', { name: 'Message' }).filter({ visible: true })).toHaveValue(
    'how much on taxis',
  )
})
