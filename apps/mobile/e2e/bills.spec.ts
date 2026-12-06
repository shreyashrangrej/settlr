import { button, createGroup, expect, seen, test } from './fixtures'

test('split a bill item by item: the table claims, then it’s saved as the expense', async ({ user: { page } }) => {
  await createGroup(page, 'Flat 4B', ['Ira'])
  await button(page, 'Split a bill').click()
  await page.getByLabel('What was it?', { exact: true }).fill('Pizza night')
  await page.getByLabel('Item 1', { exact: true }).fill('Margherita')
  await page.getByLabel('Price of item 1', { exact: true }).fill('400')
  await button(page, 'Add item').click()
  await page.getByLabel('Item 2', { exact: true }).fill('Garlic bread')
  await page.getByLabel('Price of item 2', { exact: true }).fill('200')
  await page.getByLabel('Tax, tip and service', { exact: true }).fill('60')
  await button(page, 'Share the ₹660 bill').click()

  // The bill, live: nothing claimed yet.
  await expect(page.getByRole('heading', { name: 'Pizza night' })).toBeVisible()
  await expect(seen(page, 'Nobody yet').first()).toBeVisible()

  // You had the pizza; passing the phone, Ira taps the bread.
  await button(page, 'Margherita, ₹400, not claimed').click()
  await expect(button(page, 'Margherita, ₹400, claimed')).toBeVisible()
  await expect(seen(page, '1 item still to claim.')).toBeVisible()
  await button(page, 'Claiming for Ira').click()
  await button(page, 'Garlic bread, ₹200, not claimed').click()
  await expect(seen(page, 'Every item is claimed.')).toBeVisible()
  // Tax and tip go by what each had: ₹40 and ₹20.
  await expect(seen(page, '₹440', true)).toBeVisible()
  await expect(seen(page, '₹220', true)).toBeVisible()

  // The link for whoever isn't on Settlr.
  await button(page, 'Share link').click()
  await expect(page.getByLabel('Message', { exact: true }).filter({ visible: true }).first()).toHaveValue(
    /^Tap what you had on “Pizza night” \(Flat 4B\): http:\/\/localhost:3200\/bill\/[0-9a-f]{32}$/,
  )
  await button(page, 'Close').click({ position: { x: 20, y: 40 } })

  await button(page, 'Save as expense').click()
  await expect(seen(page, 'You paid ₹660 · 2 people')).toBeVisible()
  await expect(seen(page, 'Pizza night')).toBeVisible()
  // It's no longer waiting to be claimed.
  await expect(seen(page, /^Being claimed/)).toBeHidden()
})

test('a bill being claimed waits on the group page, and can be deleted', async ({ user: { page } }) => {
  await createGroup(page, 'Flat 4B', ['Ira'])
  await button(page, 'Split a bill').click()
  await page.getByLabel('What was it?', { exact: true }).fill('Chai run')
  await page.getByLabel('Item 1', { exact: true }).fill('Masala chai')
  await page.getByLabel('Price of item 1', { exact: true }).fill('40')
  await button(page, 'Share the ₹40 bill').click()
  await expect(page.getByRole('heading', { name: 'Chai run' })).toBeVisible()
  await button(page, 'Back to Flat 4B').click()

  await expect(seen(page, 'Being claimed · 0 of 1 item')).toBeVisible()
  await seen(page, 'Chai run').click()
  await button(page, 'Delete bill').click()
  await page.getByRole('alert').getByRole('button', { name: 'Delete' }).click()
  await expect(seen(page, 'Bill deleted')).toBeVisible()
  await expect(seen(page, 'Being claimed · 0 of 1 item')).toBeHidden()
})
