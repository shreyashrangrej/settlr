// Settlr Pro, as the pricing page, the landing page and the upgrade prompts
// describe it. The limits themselves are enforced by the backend
// (packages/backend/convex/lib/plan.ts); prices are Dodo's products.

export const PRO_PRICES = {
  month: { label: '₹99', per: 'month', note: 'Billed monthly' },
  year: { label: '₹799', per: 'year', note: 'Billed yearly, about ₹67 a month' },
} as const

export type ProInterval = keyof typeof PRO_PRICES

/** Free forever: everything you need to split and settle up. */
export const FREE_FEATURES = [
  'Unlimited expenses, groups and friends',
  'Every split: equal, exact, percent, shares and by item',
  'Settle up with UPI links and payment confirmation',
  'Comments, activity, search and notifications',
  'Personal expenses and a monthly budget',
  'Receipt photos, Splitwise import and CSV export',
  '10 AI assistant messages and 5 receipt scans a month',
] as const

/** What Pro adds. */
export const PRO_FEATURES = [
  'The AI assistant and receipt scanning, up to 100 a day',
  'Recurring expenses for rent, bills and subscriptions',
  'Your own categories, category and multi-currency budgets',
  'Group budgets and group insights',
  'Email reminders to friends who aren’t on Settlr',
  'Your own email inbox for forwarded receipts',
  'Use Settlr from Claude or ChatGPT',
  'Restore deleted expenses for 30 days (7 on Free)',
  'Every accent colour, font and frame style',
] as const

/** Whether a server message is a "that's part of Settlr Pro" refusal. */
export function isProMessage(message: string) {
  return message.includes('Settlr Pro')
}
