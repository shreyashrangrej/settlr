import { givePro, receiveEmail } from '../../web/e2e/admin'
import { actingAs, button, expect, openTab, saved, seen, test } from './fixtures'

const iso = (d: Date) => d.toISOString().slice(0, 10)
const today = () => iso(new Date())
/** The 10th of last month, and its name as the app shows it. */
function lastMonth() {
  const now = new Date()
  const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 10))
  const name = date.toLocaleString('en-US', { month: 'long', timeZone: 'UTC' })
  return { date: iso(date), name: date.getUTCFullYear() === now.getUTCFullYear() ? name : `${name} ${date.getUTCFullYear()}` }
}
const personal = { currency: 'INR', category: 'food' }

test('last month: its spending, budget and recap, and finding in it', async ({ user: { page, email }, request }) => {
  const call = await actingAs(request, email)
  const last = lastMonth()
  await call('budgets:set', { currency: 'INR', amountCents: 200_000 })
  await call('personal:add', { ...personal, description: 'Groceries', category: 'groceries', amountCents: 100_000, date: last.date })
  await call('personal:add', { ...personal, description: 'Dosa', amountCents: 50_000, date: today() })
  await call('personal:add', { ...personal, description: 'Taxi', category: 'transport', amountCents: 100_000, date: today() })

  await openTab(page, 'Spending')
  await expect(seen(page, 'Dosa')).toBeVisible()
  await button(page, 'Filter').click()
  await page.getByLabel(/^Search in/).filter({ visible: true }).fill('dosa')
  await button(page, 'Show 1 expense').click()
  await expect(seen(page, 'Taxi', true)).toBeHidden()
  await button(page, 'Remove filter: “dosa”').click()
  await expect(seen(page, 'Taxi', true)).toBeVisible()

  // 1,500 this month against 1,000 the last.
  await button(page, 'Recap').click()
  await expect(seen(page, `50% more than ${last.name}’s ₹1,000`)).toBeVisible()
  await expect(seen(page, '₹1,000 · 67%')).toBeVisible()
  await button(page, 'Previous month').click()
  await expect(seen(page, 'Groceries').first()).toBeVisible()
  await expect(seen(page, /^Nothing in .* to compare with$/)).toBeVisible()
  await button(page, 'Back to spending').click()

  await button(page, 'Previous month').click()
  await expect(seen(page, 'Groceries')).toBeVisible()
  await button(page, 'Budget').click()
  await expect(seen(page, 'Spent', true)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Change budget' }).filter({ visible: true })).toHaveCount(0)
  await button(page, 'Next month').click()
  await expect(button(page, 'Change budget')).toBeVisible()
})

test('the receipt inbox: an address with Pro, then drafts added, changed and dismissed', async ({ user: { page, email } }) => {
  await openTab(page, 'Spending')
  await button(page, 'Receipt inbox').click()
  await expect(page.getByRole('heading', { name: 'A receipt inbox, with Pro' })).toBeVisible()
  givePro(email)
  await button(page, 'Make one').click()
  await expect(seen(page, /@in\.settlr\.test$/)).toBeVisible()
  await expect(seen(page, 'Nothing waiting')).toBeVisible()

  receiveEmail(email, { from: 'Swiggy <noreply@swiggy.in>', subject: 'Order from Meghana Foods', text: 'Total paid ₹642.00. Thank you' })
  receiveEmail(email, { from: 'BESCOM <bills@bescom.in>', subject: 'Power bill', text: 'Amount due ₹1,200.00' })
  receiveEmail(email, { from: 'Shop <news@shop.in>', subject: 'Big sale', text: 'Everything is ₹99.00' })
  await expect(seen(page, '3 new')).toBeVisible()
  await page.getByRole('button', { name: /^Dismiss .*Big sale/ }).click()
  await expect(seen(page, '2 new')).toBeVisible()
  await page.getByRole('button', { name: /^Add .*Meghana/ }).click()
  await expect(seen(page, '1 new')).toBeVisible()
  await page.getByRole('button', { name: /^Edit .*Power bill/ }).click()
  await page.getByLabel('Description').filter({ visible: true }).fill('Electricity')
  await page.getByLabel('Amount', { exact: true }).fill('1250')
  await button(page, 'Add to personal').click()
  await expect(seen(page, 'Nothing waiting')).toBeVisible()

  await button(page, 'Back to spending').click()
  await expect(seen(page, 'Electricity')).toBeVisible()
  await expect(seen(page, '₹1,250', true)).toBeVisible()
  await expect(seen(page, /Meghana/)).toBeVisible()
})

test('Trash: a deleted expense is put back, another deleted for good', async ({ user: { page, email }, request }) => {
  const call = await actingAs(request, email)
  for (const description of ['Wrong lunch', 'Old taxi']) {
    const expenseId = await call('personal:add', { ...personal, description, amountCents: 45_000, date: today() })
    await call('personal:remove', { expenseId })
  }
  await openTab(page, 'Spending')
  await button(page, 'Trash').click()
  await button(page, 'Delete Old taxi for good').click()
  await page.getByRole('alert').getByRole('button', { name: 'Delete' }).click()
  await expect(seen(page, 'Deleted for good')).toBeVisible()
  await button(page, 'Restore Wrong lunch').click()
  await expect(seen(page, 'Restored Wrong lunch')).toBeVisible()
  await expect(seen(page, 'Trash is empty')).toBeVisible()
  await button(page, 'Back to spending').click()
  await saved(page)
  await expect(seen(page, 'Wrong lunch', true)).toBeVisible()
  await expect(seen(page, 'Old taxi')).toBeHidden()
})

test('a family member’s month by category, and a card’s later bills', async ({ user: { page, email }, request }) => {
  givePro(email)
  const call = await actingAs(request, email)
  const memberId = await call('family:create', { name: 'Kabir', relation: 'child' })
  await call('personal:add', { ...personal, description: 'School lunch', amountCents: 25_000, date: today(), familyMemberId: memberId })
  await call('personal:add', { ...personal, description: 'Bus pass', category: 'transport', amountCents: 75_000, date: today(), familyMemberId: memberId })
  await page.goto(`/family/${memberId}`)
  await expect(seen(page, 'By category')).toBeVisible()
  await expect(seen(page, '₹1,000', true)).toBeVisible()
  await button(page, 'Find and sort').click()
  await page.getByLabel(/^Search in/).filter({ visible: true }).fill('bus')
  await button(page, 'Show 1 expense').click()
  await expect(seen(page, 'School lunch')).toBeHidden()

  const cardId = await call('creditCards:create', { name: 'Regalia', statementDay: 16, dueDay: 5, currency: 'INR' })
  const later = iso(new Date(Date.now() + 40 * 86_400_000))
  await call('personal:add', { ...personal, description: 'Hotel deposit', amountCents: 500_000, date: later, paymentMethod: 'card', creditCardId: cardId })
  await page.goto(`/cards/${cardId}`)
  await expect(seen(page, 'Nothing on this bill')).toBeVisible()
  await expect(async () => {
    await button(page, 'Next bill').click({ timeout: 2_000 })
    await expect(seen(page, 'Hotel deposit')).toBeVisible({ timeout: 1_500 })
  }).toPass()
  await expect(seen(page, '₹5,000', true)).toBeVisible()
})
