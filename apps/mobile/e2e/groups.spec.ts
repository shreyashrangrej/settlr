import { actingAs, button, createGroup, expect, fillExpense, saved, seen, slide, test, typeAmount } from './fixtures'

test('a group: add an expense on the keypad, see the balance, settle up', async ({ user: { page } }) => {
  await createGroup(page, 'Goa Trip', ['Priya', 'Rohan'])
  await expect(seen(page, '3 people · INR')).toBeVisible()

  // Add expense opens on the amount, already in the group, split 3 ways.
  await button(page, 'Add expense to Goa Trip').click()
  await expect(button(page, 'Where it goes: Goa Trip')).toBeVisible()
  await fillExpense(page, '900', 'Dinner at Thalassa')
  await expect(seen(page, '₹300 each · 3 people · you lend ₹600')).toBeVisible()
  // The description picked the category.
  await expect(button(page, 'Category: Food')).toBeVisible()
  await button(page, 'Add expense').click()

  // Back on the group: the row and your balance.
  await expect(seen(page, 'Dinner at Thalassa')).toBeVisible()
  await expect(seen(page, 'You paid ₹900 · 3 people')).toBeVisible()
  await expect(seen(page, 'you lent')).toBeVisible()
  await expect(seen(page, 'you’re owed', true)).toBeVisible()
  await expect(seen(page, 'Priya and Rohan pay you in the plan')).toBeVisible()

  // The plan: two payments, one per person.
  await button(page, 'Settle up').click()
  await expect(page.getByRole('heading', { name: 'Balances' })).toBeVisible()
  await expect(seen(page, 'Priya pays you')).toBeVisible()
  await expect(seen(page, 'Rohan pays you')).toBeVisible()
  await button(page, 'Record').click()

  // The settle sheet starts on the full planned amount.
  await expect(seen(page, '₹300', true)).toBeVisible()
  await slide(page, button(page, 'Slide to record ₹300'))
  await expect(page.getByRole('heading', { name: 'Payment recorded' })).toBeVisible()
  await expect(seen(page, 'you’re owed ₹300')).toBeVisible()
  await button(page, 'Done').click()

  // One payment left in the plan, and it shows under recent payments.
  await expect(seen(page, 'One payment clears every balance')).toBeVisible()
  await expect(seen(page, /paid you ₹300/)).toBeVisible()
})

test('a group expense split by shares', async ({ user: { page } }) => {
  await createGroup(page, 'Flat 4B', ['Ira'])
  await button(page, 'Add expense to Flat 4B').click()
  await fillExpense(page, '300', 'Groceries for the flat')
  await button(page, 'Equally · 2').click()
  await page.getByRole('tab', { name: 'Shares' }).click()
  // You 2 shares, Ira 1: you owe ₹200 of it and lend Ira ₹100.
  await button(page, 'More for You').click()
  await expect(seen(page, '+₹100')).toBeVisible()
  await button(page, 'Done').click()
  await expect(button(page, 'Shares · 2')).toBeVisible()
  await button(page, 'Add expense').click()

  await expect(seen(page, 'Groceries for the flat')).toBeVisible()
  await saved(page)
  await seen(page, 'Groceries for the flat').click()
  await expect(seen(page, 'Split by shares · 2 people')).toBeVisible()
  await expect(seen(page, '₹200')).toBeVisible()
  await expect(seen(page, '₹100', true)).toBeVisible()
})

test('editing a group expense changes it in place; one deleted meanwhile isn’t saved again', async ({ user: { page } }) => {
  await createGroup(page, 'Flat 4B', ['Ira'])
  await button(page, 'Add expense to Flat 4B').click()
  await fillExpense(page, '300', 'Groceries for the flat')
  await button(page, 'Add expense').click()
  await expect(seen(page, 'You paid ₹300 · 2 people')).toBeVisible()

  // ₹300 → ₹3,000: the same row changes and Ira owes half.
  await saved(page)
  await seen(page, 'Groceries for the flat').click()
  await page.waitForURL(/\/expense\?/)
  const expenseUrl = page.url()
  await button(page, 'Edit').click()
  await expect(seen(page, 'Edit expense', true)).toBeVisible()
  await typeAmount(page, '0')
  await button(page, 'Save changes').click()
  await expect(seen(page, '₹3,000', true)).toBeVisible()
  await button(page, 'Back to Flat 4B').click()
  await expect(seen(page, 'You paid ₹3,000 · 2 people')).toBeVisible()
  await expect(page.getByText(/^You paid ₹/).filter({ visible: true })).toHaveCount(1)
  await expect(seen(page, '₹1,500', true)).toBeVisible()

  // Deleted in another tab while the edit is open: Save refuses instead of adding a copy.
  await seen(page, 'Groceries for the flat').click()
  await button(page, 'Edit').click()
  await expect(seen(page, 'Edit expense', true)).toBeVisible()
  const other = await page.context().newPage()
  await other.goto(expenseUrl)
  await button(other, 'Delete').click()
  await other.getByRole('alert').getByRole('button', { name: 'Delete' }).click()
  await expect(seen(other, 'Deleted. It’s in Trash for 30 days.')).toBeVisible()
  await button(page, 'Save changes').click()
  await expect(seen(page, 'This expense isn’t there any more. It may have been deleted.')).toBeVisible()
  await other.goto(`/groups/${new URL(expenseUrl).searchParams.get('parent')}`)
  await expect(seen(other, 'Nobody owes you anything here')).toBeVisible()
  await expect(other.getByText(/^You paid ₹/).filter({ visible: true })).toHaveCount(0)
})

test('editing an expense keeps the tags, currency and items added on the web', async ({ user: { page, email }, request }) => {
  await createGroup(page, 'Goa trip', ['Ira'])
  const groupId = new URL(page.url()).pathname.split('/').pop()!
  const call = await actingAs(request, email)
  const date = new Date().toISOString().slice(0, 10)
  const base = { groupId, amountCents: 90_000, paidBy: 'm1', splitAmong: ['m1', 'm2'], category: 'food', date }
  const original = { amountCents: 1_000, currency: 'USD', rate: 90 }
  const items = [
    { name: 'Fish thali', amountCents: 60_000, memberIds: ['m1'] },
    { name: 'Prawn curry', amountCents: 30_000, memberIds: ['m2'] },
  ]
  const shackId = await call('groups:addExpense', { ...base, description: 'Shack dinner', tags: ['beach'], original })
  const lunchId = await call('groups:addExpense', { ...base, description: 'Beach lunch', tags: ['lunch'], split: { mode: 'items', items } })

  // Renamed on the phone, which edits neither tags, currency nor items.
  for (const [name, tag] of [['Shack dinner', 'beach'], ['Beach lunch', 'lunch']] as const) {
    await seen(page, name).click()
    await expect(seen(page, tag, true)).toBeVisible()
    await button(page, 'Edit').click()
    await expect(page.getByLabel('Description')).toHaveValue(name)
    await page.getByLabel('Description').fill(`${name}, day 2`)
    await button(page, 'Save changes').click()
    await expect(seen(page, `${name}, day 2`)).toBeVisible()
    await expect(seen(page, tag, true)).toBeVisible()
    await button(page, 'Back to Goa trip').click()
  }

  const saved = (expenseId: unknown) => call('groups:expense', { groupId, expenseId }, 'query')
  expect(await saved(shackId)).toMatchObject({ description: 'Shack dinner, day 2', original, tags: ['beach'] })
  expect(await saved(lunchId)).toMatchObject({ description: 'Beach lunch, day 2', split: { mode: 'items', items }, tags: ['lunch'] })
})

test('a group that is still loading is never reported as added', async ({ user: { page } }) => {
  await createGroup(page, 'Goa Trip', ['Priya'])

  // Hold the backend's replies, so the group picked below stays loading.
  let hold = false
  const held: Array<string | Buffer> = []
  let release = () => {}
  await page.routeWebSocket(/\/sync$/, (ws) => {
    const server = ws.connectToServer()
    ws.onMessage((message) => server.send(message))
    server.onMessage((message) => (hold ? held.push(message) : ws.send(message)))
    release = () => {
      hold = false
      for (const message of held.splice(0)) ws.send(message)
    }
  })
  await page.goto('/')
  await expect(button(page, 'Profile and settings')).toBeVisible()

  await button(page, 'Add expense').click()
  hold = true
  await button(page, 'Where it goes: Personal').click()
  await page.getByLabel('Where does it go?').getByText('Goa Trip', { exact: true }).click()
  await expect(button(page, 'Where it goes: Goa Trip')).toBeVisible()
  await fillExpense(page, '600', 'Taxi to the airport')
  await button(page, 'Add expense').click()
  await expect(seen(page, 'Still loading the group. Try again in a moment.')).toBeVisible()

  release()
  await expect(seen(page, 'you lend ₹300')).toBeVisible()
  await button(page, 'Add expense').click()
  await expect(seen(page, 'Expense added to Goa Trip')).toBeVisible()
})
