import { createGroup, expect, signIn, test, uniqueEmail } from './fixtures'

// Someone added by email before they have an account finds both the friend
// request and the group invite waiting once they sign up.
test('a friend request and a group invite wait for someone who signs up later', async ({
  user: { page },
  browser,
}) => {
  const bobEmail = uniqueEmail('Bob')
  const main = page.getByRole('main')

  // A friend request to Bob's address.
  await page.goto('/friends')
  await main.getByLabel('Name').fill('Bobby')
  await main.getByLabel('Email').fill(bobEmail)
  await main.getByRole('button', { name: 'Add friend' }).click()
  await page.waitForURL(/\/friends\/[^/]+$/)

  // A group with Bob typed in by his email address.
  await createGroup(page, 'Flat 4B', ['Cara', bobEmail])
  await page.goto(`${page.url()}/edit`)
  await expect(main.getByRole('textbox', { name: 'Member 3' })).toHaveValue(bobEmail)
  await expect(main.getByText('Invited', { exact: true })).toBeVisible()

  // Bob signs up afterwards.
  const context = await browser.newContext()
  const bob = await context.newPage()
  await signIn(bob, bobEmail, 'Bob Test')
  await bob.goto('/notifications')
  const bobMain = bob.getByRole('main')
  await expect(bobMain.getByText('Group invites', { exact: true })).toBeVisible()
  await expect(bobMain.getByText('Friend requests', { exact: true })).toBeVisible()

  await bobMain.getByRole('button', { name: 'Join Flat 4B' }).click()
  await bob.waitForURL(/\/groups\/[^/]+$/)
  await expect(bobMain.getByRole('heading', { name: 'Flat 4B' })).toBeVisible()

  await bob.goto('/notifications')
  await expect(bobMain.getByText('Group invites', { exact: true })).toBeHidden()
  await bobMain.getByRole('button', { name: 'Accept' }).click()
  await bob.waitForURL(/\/friends\/[^/]+$/)
  await context.close()

  // Alice's group now has Bob under his own name, linked.
  await page.reload()
  await expect(main.getByRole('textbox', { name: 'Member 3' })).toHaveValue('Bob Test')
  await expect(main.getByText('Invited', { exact: true })).toBeHidden()
})
