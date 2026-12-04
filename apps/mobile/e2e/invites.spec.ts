import { button, expect, mutationAs, seen, test, uniqueEmail } from './fixtures'

// Someone else adds you to their group by your email address; the invite
// waits in Notifications, and joining opens the group.
test('a group invite by email is joined from Notifications', async ({
  user: { page, email },
  request,
}) => {
  await mutationAs(request, uniqueEmail('dana'), 'groups:create', {
    name: 'Road trip',
    currency: 'INR',
    members: ['Esha', email],
  })

  await expect(button(page, 'Notifications, 1 unread')).toBeVisible()
  await button(page, 'Notifications, 1 unread').click()
  await expect(seen(page, 'Road trip')).toBeVisible()
  await expect(seen(page, /added you to this group/)).toBeVisible()
  await button(page, 'Join').click()

  await expect(page.getByRole('heading', { name: 'Road trip', exact: true })).toBeVisible()
  await expect(seen(page, '3 people · INR')).toBeVisible()
})
