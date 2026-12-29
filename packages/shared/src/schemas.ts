import { z } from 'zod'

// Shared schemas: the same definitions validate URL search params in the
// router, form input on the client, and server function input on the server.

export const CURRENCIES = ['USD', 'EUR', 'GBP', 'INR', 'CAD', 'AUD'] as const
export type Currency = (typeof CURRENCIES)[number]

// The built-in categories, in the order pickers list them ('other' last).
// Clients must cope with a category they don't know (an older Android app
// meeting a newer one): show it as 'other'.
export const CATEGORIES = [
  'food',
  'groceries',
  'transport',
  'lodging',
  'rent',
  'utilities',
  'subscriptions',
  'shopping',
  'health',
  'education',
  'entertainment',
  'gifts',
  'other',
] as const
export type Category = (typeof CATEGORIES)[number]

/** Whether `value` is one of the built-in categories. */
export function isCategory(value: string): value is Category {
  return (CATEGORIES as ReadonlyArray<string>).includes(value)
}

// Your own categories (the `categories` table): a name, an icon and a
// label hue. An expense in one keeps the built-in `category` 'other' (what
// clients that don't know it show) plus a copy of it, `customCategory`.
export const CATEGORY_HUES = [
  'green',
  'blue',
  'violet',
  'rose',
  'orange',
  'amber',
  'teal',
  'red',
  'gray',
] as const
export type CategoryHue = (typeof CATEGORY_HUES)[number]

// Lucide icon names; each client maps them to its own icon components and
// falls back to 'tag' for one it doesn't have.
export const CATEGORY_ICONS = [
  'tag',
  'house',
  'repeat',
  'shirt',
  'heart-pulse',
  'pill',
  'graduation-cap',
  'book-open',
  'gift',
  'plane',
  'car',
  'fuel',
  'coffee',
  'utensils',
  'paw-print',
  'baby',
  'dumbbell',
  'briefcase',
  'wrench',
  'smartphone',
  'wifi',
  'music',
  'gamepad',
  'sparkles',
] as const
export type CategoryIcon = (typeof CATEGORY_ICONS)[number]

export const CATEGORY_NAME_MAX = 30
export const MAX_CUSTOM_CATEGORIES = 40

/**
 * Family members (Settlr Pro): people you pay for, like a parent or a
 * child. Their expenses are yours, tagged with who they were for; nothing
 * is split.
 */
export const FAMILY_RELATIONS = [
  'partner',
  'child',
  'parent',
  'sibling',
  'grandparent',
  'relative',
  'other',
] as const
export type FamilyRelation = (typeof FAMILY_RELATIONS)[number]
export const FAMILY_RELATION_LABELS: Record<FamilyRelation, string> = {
  partner: 'Partner',
  child: 'Child',
  parent: 'Parent',
  sibling: 'Sibling',
  grandparent: 'Grandparent',
  relative: 'Relative',
  other: 'Other',
}
export const FAMILY_NAME_MAX = 40

/**
 * How an expense or a settle-up payment was paid. Optional on every
 * expense and payment; left unset, it just isn't shown.
 */
export const PAYMENT_METHODS = ['cash', 'upi', 'card'] as const
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]
export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Cash',
  upi: 'UPI',
  card: 'Credit card',
}
export function isPaymentMethod(value: unknown): value is PaymentMethod {
  return (PAYMENT_METHODS as ReadonlyArray<unknown>).includes(value)
}
export const MAX_FAMILY_MEMBERS = 20

export const familyMemberForm = z.object({
  name: z.string().trim().min(1, 'Give them a name.').max(FAMILY_NAME_MAX),
  relation: z.enum(FAMILY_RELATIONS),
})

/** A custom category as expenses carry it. */
export type CustomCategory = { id: string; name: string; icon: string; hue: string }

export const customCategoryForm = z.object({
  name: z.string().trim().min(1, 'Give it a name.').max(CATEGORY_NAME_MAX),
  icon: z.enum(CATEGORY_ICONS),
  hue: z.enum(CATEGORY_HUES),
})

/**
 * What an expense is grouped and filtered by: its custom category's id, or
 * its built-in category.
 */
export function categoryKey(expense: {
  category: string
  customCategory?: { id: string } | null
}): string {
  return expense.customCategory?.id ?? expense.category
}

export const EXPENSE_SORTS = ['date', 'amount'] as const
export const SORT_ORDERS = ['desc', 'asc'] as const
// "Show more" lists grow by this many rows at a time.
export const LIST_STEP = 20
export const MAX_LIST_LIMIT = 500

const id = z.string().trim().min(1).max(64)
const isoDate = z.iso.date('Pick a date')
/** The largest amount anything takes: 1,000,000.00. */
export const MAX_AMOUNT_CENTS = 100_000_000
// Integer minor units (cents); never floats for money.
const amountCents = z
  .number()
  .int()
  .positive('Amount must be greater than zero')
  .max(MAX_AMOUNT_CENTS, 'That amount is too large')
const description = z.string().trim().min(1, 'Describe the expense').max(80)
// Search params arrive as strings, so the number is coerced.
const limit = z.coerce
  .number()
  .int()
  .min(1)
  .max(MAX_LIST_LIMIT)
  .default(LIST_STEP)
  .catch(LIST_STEP)

// --- Search params --------------------------------------------------------

// Every field has a default and a catch, so a hand-edited or stale URL never
// throws: invalid values quietly fall back to the default.

// The filters every expense list has (group, friend and personal): a text
// search, a category, and the sort. `paidBy` is a group member id, or 'me'
// / 'friend' on a friend's page; empty means anyone.
const expenseFilterFields = {
  q: z.string().trim().max(100).default('').catch(''),
  // 'all', a built-in category, or the id of one of your own.
  category: z
    .string()
    .regex(/^[a-z0-9]{1,64}$/)
    .default('all')
    .catch('all'),
  paidBy: z.string().max(64).default('').catch(''),
  sort: z.enum(EXPENSE_SORTS).default('date').catch('date'),
  order: z.enum(SORT_ORDERS).default('desc').catch('desc'),
}

export const expenseFilterDefaults = {
  q: '',
  category: 'all',
  paidBy: '',
  sort: 'date',
  order: 'desc',
} as const
export const expenseFilterSchema = z.object(expenseFilterFields)
export type ExpenseFilter = z.infer<typeof expenseFilterSchema>

/** True when `filter` narrows the list (sorting doesn't). */
export function isFiltered(filter: Pick<ExpenseFilter, 'q' | 'category' | 'paidBy'>) {
  return filter.q !== '' || filter.category !== 'all' || filter.paidBy !== ''
}

// A group's expenses: the filters plus the "show more" length, and whether
// settled history (everything up to the last day nobody owed anything) is
// folded away, as it is until you open it.
export const expenseSearchDefaults = { ...expenseFilterDefaults, limit: LIST_STEP, settled: 'hide' } as const
export const expenseSearchSchema = expenseFilterSchema.extend({
  limit,
  settled: z.enum(['hide', 'show']).default('hide').catch('hide'),
})
export type ExpenseSearch = z.infer<typeof expenseSearchSchema>

// A friend's page: the ledger's filters and length, and which form the side
// panel opens on (the dashboard's "Settle" buttons link to `?tab=payment`).
export const friendSearchDefaults = { ...expenseSearchDefaults, tab: 'expense' } as const
export const friendSearchSchema = expenseSearchSchema.extend({
  paidBy: z.enum(['', 'me', 'friend']).default('').catch(''),
  tab: z.enum(['expense', 'payment']).default('expense').catch('expense'),
})
export type FriendSearch = z.infer<typeof friendSearchSchema>

// An empty month means "the current month".
export const monthSearchDefaults = { month: '' } as const
export const monthSearchSchema = z.object({
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .or(z.literal(''))
    .default('')
    .catch(''),
})

// Personal expenses: one month, with the same filters (everything there is
// paid by you, so `paidBy` stays empty).
export const personalSearchDefaults = { ...monthSearchDefaults, ...expenseFilterDefaults } as const
export const personalSearchSchema = monthSearchSchema.extend(expenseFilterFields)
export type PersonalSearch = z.infer<typeof personalSearchSchema>

// All expenses (/expenses): one month across groups, friends and personal,
// with the same filters plus where the expense lives (`source`), and the
// "show more" length. Payers differ per source, so there's no `paidBy`.
export const EXPENSE_SOURCES = ['group', 'friend', 'personal'] as const
export type ExpenseSource = (typeof EXPENSE_SOURCES)[number]
export const allExpensesSearchDefaults = {
  ...monthSearchDefaults,
  ...expenseFilterDefaults,
  source: 'all',
  tag: '',
  limit: LIST_STEP,
} as const
export const allExpensesSearchSchema = monthSearchSchema.extend({
  ...expenseFilterFields,
  source: z.enum(['all', ...EXPENSE_SOURCES]).default('all').catch('all'),
  tag: z.string().trim().max(24).default('').catch(''),
  limit,
})
export type AllExpensesSearch = z.infer<typeof allExpensesSearchSchema>

// The assistant (/assistant): `prompt` starts its message box with text,
// e.g. from search's "Ask the AI assistant about …".
export const assistantSearchSchema = z.object({
  prompt: z
    .string()
    .default('')
    .catch('')
    .transform((prompt) => prompt.slice(0, 500)),
})

// --- Connecting an MCP client (/connect) -----------------------------------
// The OAuth parameters the page reads; it passes the whole query on as is.

export const connectSearchSchema = z.object({
  client_id: z.string().max(200).default('').catch(''),
  consent_code: z.string().max(200).default('').catch(''),
})

// --- Receipts -------------------------------------------------------------
// The same limits as convex/lib/receipts.ts, which re-checks every upload.

export const RECEIPT_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/pdf',
] as const
export const MAX_RECEIPT_BYTES = 10 * 1024 * 1024

// --- Form input -----------------------------------------------------------
// The Convex functions re-check the same limits (convex/lib/input.ts).

// A group member as typed: a name (up to 40 characters) or an email
// address, which invites that person (or links them, if they're a
// connected friend).
const memberName = (required: string) =>
  z
    .string()
    .trim()
    .min(1, required)
    .max(254)
    .refine(
      (value) => value.length <= 40 || z.email().safeParse(value).success,
      'Keep member names under 40 characters',
    )

export const createGroupInput = z.object({
  name: z.string().trim().min(1, 'Give the group a name').max(60),
  currency: z.enum(CURRENCIES),
  // Everyone except you; you're always the first member.
  members: z
    .array(memberName('Enter a name or email'))
    .min(1, 'Add at least one other member')
    .max(19, 'A group can have up to 20 members')
    .refine(
      (names) =>
        new Set(names.map((n) => n.toLowerCase())).size === names.length,
      'Member names must be unique',
    ),
})

// The whole member list after editing: members with an `id` are kept (and
// may be renamed), those without are new, and anyone missing is removed.
export const editGroupInput = z.object({
  name: z.string().trim().min(1, 'Give the group a name').max(60),
  currency: z.enum(CURRENCIES),
  members: z
    .array(
      z.object({
        id: z.string().optional(),
        name: memberName('Every member needs a name'),
        // One of your connected friends, or null for "not on Settlr".
        friendId: z.string().nullable(),
      }),
    )
    .min(2, 'A group needs at least two members')
    .max(20, 'A group can have up to 20 members')
    .refine(
      (members) =>
        new Set(members.map((m) => m.name.toLowerCase())).size === members.length,
      'Member names must be unique',
    ),
})

const tags = z.array(z.string().max(24, 'Keep each tag under 24 characters')).max(5, 'Use at most 5 tags')

export const FREQUENCIES = ['weekly', 'monthly', 'yearly'] as const
export type Frequency = (typeof FREQUENCIES)[number]

export const addExpenseInput = z.object({
  description,
  amountCents,
  paidBy: id,
  splitAmong: z.array(id).min(1, 'Split between at least one person'),
  category: z.enum(CATEGORIES),
  date: isoDate,
  tags: tags.optional(),
})

export const addFriendInput = z.object({
  name: z.string().trim().min(1, 'Enter their name').max(60),
  email: z
    .email('Enter a valid email address')
    .max(254)
    .optional()
    .or(z.literal('').transform(() => undefined)),
})

export const friendExpenseInput = z.object({
  description,
  amountCents,
  currency: z.enum(CURRENCIES),
  category: z.enum(CATEGORIES),
  paidBy: z.enum(['me', 'friend']),
  split: z.enum(['equal', 'full', 'exact']),
  // With 'exact': what the person who didn't pay owes.
  owedCents: z.number().int().min(0).optional(),
  date: isoDate,
  tags: tags.optional(),
})


export const friendPaymentInput = z.object({
  amountCents,
  currency: z.enum(CURRENCIES),
  paidBy: z.enum(['me', 'friend']),
  note: z.string().trim().max(80).optional(),
  date: isoDate,
  // Cash, UPI or card; null for not noted.
  paymentMethod: z.enum(PAYMENT_METHODS).nullable().optional(),
})
export type FriendPaymentInput = z.infer<typeof friendPaymentInput>

export const personalExpenseInput = z.object({
  description,
  amountCents,
  currency: z.enum(CURRENCIES),
  category: z.enum(CATEGORIES),
  date: isoDate,
  tags: tags.optional(),
})

// --- Forms ----------------------------------------------------------------

export const OTP_LENGTH = 6

export const emailOtpRequest = z.object({
  email: z.email('Enter a valid email address'),
})

export const emailOtpVerify = emailOtpRequest.extend({
  otp: z
    .string()
    .regex(new RegExp(`^\\d{${OTP_LENGTH}}$`), `Enter the ${OTP_LENGTH}-digit code`),
})

// Email-code sign-ups start without a name and are asked for one; Google
// sign-ups use the name on the Google account. convex/auth.ts re-checks it.
export const NAME_MAX_LENGTH = 80

export const profileName = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Enter your full name')
    .max(NAME_MAX_LENGTH, `Keep it under ${NAME_MAX_LENGTH} characters`),
})
