import { addExpense, createGroup, expect, otherUser, test } from './fixtures'

// Universal search: Ctrl/⌘ K (or the top bar's Search) opens a palette that
// finds expenses, groups and friends, opens them where they live, remembers
// recent searches and hands anything else to the assistant.
test('search finds an expense and a group, and opens them', async ({ user: { page }, browser }) => {
  await createGroup(page, 'Goa Trip', ['Rohan', 'Priya'])
  const groupUrl = page.url()
  await addExpense(page, '750', 'Taxi to the airport')
  await page.goto('/dashboard')

  // Ctrl+K, a few letters, Enter: the expense, filtered on its group's page.
  await page.keyboard.press('ControlOrMeta+k')
  const dialog = page.getByRole('dialog', { name: 'Search' })
  const box = dialog.getByRole('combobox', { name: 'Search' })
  await expect(box).toBeFocused()
  await box.fill('tax air')
  const taxi = dialog.getByRole('option', { name: /Taxi to the airport/ })
  await expect(taxi).toBeVisible()
  await expect(taxi).toContainText('Goa Trip')
  await expect(taxi).toHaveAttribute('aria-selected', 'true')
  await box.press('Enter')
  await expect(dialog).toBeHidden()
  await page.waitForURL(`${groupUrl}?q=Taxi+to+the+airport`)
  await expect(page.getByRole('main').getByRole('cell', { name: /^Taxi to the airport/ })).toBeVisible()

  // A member's name finds their group; the arrow keys move between results.
  await page.getByRole('button', { name: 'Search' }).click()
  await box.fill('rohan')
  const group = dialog.getByRole('option', { name: /Goa Trip/ })
  await expect(group).toContainText('With Rohan')
  await expect(group).toHaveAttribute('aria-selected', 'true')
  await box.press('ArrowDown')
  await expect(group).toHaveAttribute('aria-selected', 'false')
  await box.press('ArrowUp')
  await box.press('Enter')
  await page.waitForURL(groupUrl)

  // Opened again, it starts with the recent searches and the pages.
  await page.keyboard.press('ControlOrMeta+k')
  await expect(box).toHaveValue('')
  const recent = dialog.getByRole('group', { name: 'Recent searches' })
  await expect(recent.getByRole('option')).toHaveText(['rohan', 'tax air'])
  await dialog.getByRole('group', { name: 'Go to' }).getByRole('option', { name: 'Budget' }).click()
  await page.waitForURL('**/budget')

  // Anything else goes to the assistant, already typed in.
  await page.keyboard.press('ControlOrMeta+k')
  await box.fill('how much on taxis')
  await dialog.getByRole('option', { name: 'Ask the AI assistant about “how much on taxis”' }).click()
  await page.waitForURL('**/assistant?prompt=how+much+on+taxis')
  await expect(page.getByLabel('Message the AI Assistant')).toHaveValue('how much on taxis')

  // Someone else finds none of it.
  const mallory = await otherUser(browser, 'Mallory')
  await mallory.page.keyboard.press('ControlOrMeta+k')
  const theirs = mallory.page.getByRole('dialog', { name: 'Search' })
  await theirs.getByRole('combobox', { name: 'Search' }).fill('taxi')
  await expect(theirs.getByText('Nothing matches “taxi”.')).toBeVisible()
  await mallory.close()
})

test('search adds an expense with a friend it found', async ({ user: { page } }) => {
  await page.goto('/friends')
  await page.getByLabel('Name').fill('Sam Carter')
  await page.getByRole('button', { name: 'Add friend' }).click()
  await page.waitForURL(/\/friends\/[^/?]+$/)
  const friendUrl = page.url()
  await page.goto('/dashboard')

  await page.keyboard.press('ControlOrMeta+k')
  const dialog = page.getByRole('dialog', { name: 'Search' })
  await dialog.getByRole('combobox', { name: 'Search' }).fill('sam')
  await expect(dialog.getByRole('option', { name: /Sam Carter/ }).first()).toBeVisible()
  await dialog.getByRole('option', { name: 'Add an expense with Sam Carter' }).click()

  const form = page.getByRole('dialog', { name: 'Add expense' })
  await form.getByLabel('Amount').fill('40')
  await form.getByLabel('Description').fill('Movie tickets')
  await form.getByRole('button', { name: 'Add expense' }).click()
  await expect(form).toBeHidden()

  await page.goto(friendUrl)
  await expect(page.getByRole('main').getByRole('cell', { name: /^Movie tickets/ })).toBeVisible()
})
