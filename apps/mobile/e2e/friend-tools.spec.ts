import { givePro } from '../../web/e2e/admin'
import { actingAs, button, createGroup, expect, seen, slide, test, uniqueEmail } from './fixtures'

const today = () => new Date().toISOString().slice(0, 10)

test('a payment with a friend is changed, then deleted', async ({ user: { page, email }, request }) => {
  const call = await actingAs(request, email)
  const friendId = await call('friends:create', { name: 'Sam Carter' })
  const base = { friendId, currency: 'INR', date: today() }
  await call('friends:addExpense', { ...base, description: 'Coffee beans', amountCents: 120_000, category: 'groceries', paidBy: 'me', split: 'equal' })
  await call('friends:addExpense', { ...base, description: 'Movie tickets', amountCents: 40_000, category: 'entertainment', paidBy: 'friend', split: 'equal' })
  await call('friends:addPayment', { ...base, amountCents: 20_000, paidBy: 'friend' })
  await page.goto(`/friends/${friendId}`)

  // Sam owes 600 - 200 - 200. The stats are the expenses alone.
  await expect(page.getByLabel('Shared: ₹1,600')).toBeVisible()
  await expect(page.getByLabel('Your share: ₹800')).toBeVisible()
  await expect(button(page, 'Request ₹200 from Sam Carter')).toBeVisible()

  await seen(page, 'Sam paid you').click()
  await page.getByLabel('Amount paid').fill('300')
  await page.getByLabel('Note').fill('Bank transfer')
  await button(page, 'Save').click()
  await expect(button(page, 'Request ₹100 from Sam Carter')).toBeVisible()
  await expect(seen(page, /Bank transfer/)).toBeVisible()

  // It was the other way round: Sam owes 400 + 300.
  await seen(page, 'Sam paid you').click()
  await page.getByRole('tab', { name: 'You paid Sam' }).click()
  await button(page, 'Save').click()
  await expect(button(page, 'Request ₹700 from Sam Carter')).toBeVisible()

  await seen(page, 'You paid Sam').click()
  await button(page, 'Delete').click()
  await page.getByRole('alert').getByRole('button', { name: 'Delete' }).click()
  await expect(seen(page, 'Payment deleted')).toBeVisible()
  await expect(button(page, 'Request ₹400 from Sam Carter')).toBeVisible()

  // Find by who paid.
  await button(page, 'Find and sort').click()
  await button(page, 'Paid by Sam Carter').click()
  await button(page, 'Show 1 expense').click()
  await expect(seen(page, 'Movie tickets')).toBeVisible()
  await expect(seen(page, 'Coffee beans')).toBeHidden()
})

test('paying a friend by UPI: their ID, the QR code, then recorded', async ({ user: { page, email }, request }) => {
  const call = await actingAs(request, email)
  const friendId = await call('friends:create', { name: 'Rohan' })
  await call('friends:addExpense', { friendId, currency: 'INR', date: today(), description: 'Movie tickets', amountCents: 90_000, category: 'entertainment', paidBy: 'friend', split: 'equal' })
  await page.goto(`/friends/${friendId}`)
  await button(page, 'Friend options').click()
  await seen(page, 'Add their UPI ID').click()
  await page.getByLabel('UPI ID', { exact: true }).fill('nonsense')
  await button(page, 'Save').click()
  await expect(seen(page, 'Enter a UPI id like name@bank.')).toBeVisible()
  await page.getByLabel('UPI ID', { exact: true }).fill('rohan@okaxis')
  await button(page, 'Save').click()
  await expect(seen(page, 'UPI ID saved')).toBeVisible()

  await button(page, 'Settle up').click()
  await expect(seen(page, 'rohan@okaxis')).toBeVisible()
  // The other way round, Rohan owes nothing: no balance to settle, no UPI.
  await expect(seen(page, 'you owe ₹450')).toBeVisible()
  await button(page, 'Swap who paid').click()
  await expect(seen(page, /^(you owe|owes you) ₹450/)).toBeHidden()
  await expect(seen(page, 'rohan@okaxis')).toBeHidden()
  await expect(seen(page, 'you owe ₹900')).toBeVisible()
  await button(page, 'Swap who paid').click()
  await button(page, 'Show QR').click()
  await expect(page.getByRole('img', { name: 'UPI QR code to pay Rohan ₹450' })).toBeVisible()
  await button(page, 'Record it').click()
  await expect(page.getByRole('heading', { name: 'All square with Rohan' })).toBeVisible()
  await button(page, 'Done').click()
  const friend = (await call('friends:get', { friendId }, 'query')) as { balances: Record<string, number> }
  expect(friend.balances).toEqual({})
})

test('a payment when nothing is owed, in a currency you pick', async ({ user: { page, email }, request }) => {
  const call = await actingAs(request, email)
  const friendId = await call('friends:create', { name: 'Sam Carter' })
  await page.goto(`/friends/${friendId}`)
  await button(page, 'Settle up').click()
  await button(page, 'Currency: INR').click()
  await button(page, '$ USD').click()
  await button(page, 'Swap who paid').click()
  await page.getByLabel('Amount paid').fill('25')
  await expect(seen(page, 'you’re owed $25')).toBeVisible()
  await slide(page, button(page, 'Slide to record $25'))
  await expect(page.getByRole('heading', { name: 'Payment recorded' })).toBeVisible()
  await button(page, 'Done').click()
  const friend = (await call('friends:get', { friendId }, 'query')) as { balances: Record<string, number> }
  expect(friend.balances).toEqual({ USD: 2_500 })
})

test('across everything with a friend: one balance per group, all settled at once', async ({ user: { page, email }, request }) => {
  await createGroup(page, 'Goa Trip', ['Priya'])
  const groupId = new URL(page.url()).pathname.split('/').pop()!
  const call = await actingAs(request, email)
  const pal = uniqueEmail('priya')
  const friendId = await call('friends:create', { name: 'Priya', email: pal })
  const other = await actingAs(request, pal)
  const { requests } = (await other('notifications:list', {}, 'query')) as { requests: Array<{ id: string }> }
  await other('notifications:acceptRequest', { requestId: requests[0]!.id })
  await call('groups:update', { groupId, name: 'Goa Trip', currency: 'INR', members: [{ id: 'm1', name: 'Alice' }, { id: 'm2', name: 'Priya', friendId }] })
  await call('groups:addExpense', { groupId, description: 'Villa', amountCents: 100_000, paidBy: 'm1', splitAmong: ['m1', 'm2'], category: 'lodging', date: today() })
  await call('friends:addExpense', { friendId, currency: 'INR', date: today(), description: 'Lunch', amountCents: 20_000, category: 'food', paidBy: 'friend', split: 'equal' })

  await page.goto(`/friends/${friendId}`)
  await expect(seen(page, 'Priya owes you ₹400')).toBeVisible()
  await expect(button(page, 'Settle up in Just you two: -₹100').or(button(page, 'Settle up in Just you two: −₹100'))).toBeVisible()

  // A group's row settles there: part of it, noted as cash.
  await button(page, 'Settle up in Goa Trip: +₹500').click()
  await expect(seen(page, '₹500', true)).toBeVisible()
  await page.goBack()

  await button(page, 'Settle everything').click()
  await page.getByRole('alert').getByRole('button', { name: 'Settle everything' }).click()
  await expect(seen(page, 'All square with Priya · 2 payments recorded')).toBeVisible()
  const group = (await call('groups:get', { groupId }, 'query')) as { members: Array<{ netCents: number }> }
  expect(group.members.map((m) => m.netCents)).toEqual([0, 0])
})

test('reminding someone who isn’t on Settlr by email is Pro', async ({ user: { page, email }, request }) => {
  const call = await actingAs(request, email)
  const friendId = await call('friends:create', { name: 'Sam Carter', email: uniqueEmail('sam') })
  await call('friends:addExpense', { friendId, currency: 'INR', date: today(), description: 'Lunch', amountCents: 20_000, category: 'food', paidBy: 'me', split: 'equal' })
  await page.goto(`/friends/${friendId}`)
  await button(page, 'Remind Sam by email').click()
  await expect(page.getByRole('heading', { name: 'Email reminders come with Pro' })).toBeVisible()
  await button(page, 'See Settlr Pro').click()
  givePro(email)
  await expect(seen(page, 'You’re on Settlr Pro')).toBeVisible()
})
