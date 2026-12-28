// Settlr Pro, as the pricing page, the landing page, the upgrade prompts and
// the Android app describe it. The limits themselves are enforced by the backend
// (packages/backend/convex/lib/plan.ts); prices are Dodo's products.

export const PRO_PRICES = {
  month: { label: '₹99', per: 'month', note: 'Billed monthly' },
  year: { label: '₹799', per: 'year', note: 'Billed yearly, about ₹67 a month' },
} as const

export type ProInterval = keyof typeof PRO_PRICES

/** A year of Pro against twelve months of it: ₹389 less, 33% off. */
export const YEARLY_SAVING = { amount: '₹389', percent: '33%' } as const

/**
 * Free and Pro row by row, for the landing page's comparison table: `true`
 * is included, `false` isn't, a string says how much.
 */
export const PLAN_COMPARISON: ReadonlyArray<{
  group: string
  rows: ReadonlyArray<{ feature: string; free: boolean | string; pro: boolean | string }>
}> = [
  {
    group: 'Splitting and settling up',
    rows: [
      { feature: 'Expenses, groups and friends', free: 'Unlimited', pro: 'Unlimited' },
      { feature: 'Equal, exact, percent, share and item splits', free: true, pro: true },
      { feature: 'Settle up over UPI, with payment confirmation', free: true, pro: true },
      { feature: 'Comments, activity, search and notifications', free: true, pro: true },
      { feature: 'Receipt photos, Splitwise import and CSV export', free: true, pro: true },
    ],
  },
  {
    group: 'AI',
    rows: [
      { feature: 'AI assistant messages', free: '10 a month', pro: 'Up to 100 a day' },
      { feature: 'Receipt scans that fill in the form', free: '5 a month', pro: 'Up to 100 a day' },
      { feature: 'Use Settlr from Claude or ChatGPT', free: false, pro: true },
    ],
  },
  {
    group: 'Tracking, budgets and automation',
    rows: [
      { feature: 'A monthly budget', free: true, pro: true },
      { feature: 'Family members: what you spend on each of them', free: false, pro: true },
      { feature: 'Recurring expenses for rent, bills and subscriptions', free: false, pro: true },
      { feature: 'Your own categories, category and multi-currency budgets', free: false, pro: true },
      { feature: 'Group budgets and group insights', free: false, pro: true },
      { feature: 'Email reminders to friends who aren’t on Settlr', free: false, pro: true },
      { feature: 'An email inbox for forwarded receipts', free: false, pro: true },
    ],
  },
  {
    group: 'Everything else',
    rows: [
      { feature: 'Restore deleted expenses', free: 'For 7 days', pro: 'For 30 days' },
      { feature: 'Light and dark themes', free: true, pro: true },
      { feature: 'Accent colours, base tones, fonts and frame styles', free: false, pro: true },
    ],
  },
]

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
  'Family members: track what you spend on parents, kids and partners',
  'Recurring expenses for rent, bills and subscriptions',
  'Your own categories, category and multi-currency budgets',
  'Group budgets and group insights',
  'Email reminders to friends who aren’t on Settlr',
  'Your own email inbox for forwarded receipts',
  'Use Settlr from Claude or ChatGPT',
  'Restore deleted expenses for 30 days (7 on Free)',
  'Every accent colour, base tone, font and frame style',
] as const

/** Whether a server message is a "that's part of Settlr Pro" refusal. */
export function isProMessage(message: string) {
  return message.includes('Settlr Pro')
}
