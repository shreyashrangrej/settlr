import { v, type Infer } from 'convex/values'

import type { AssetKind } from '@settlr/shared/assets'
import type { Category, Currency, FamilyRelation, PaymentMethod } from '@settlr/shared/schemas'

// Convex validators for the enums in packages/shared/src/schemas.ts. The type checks
// below fail the build if the two lists drift apart.

export const currency = v.union(
  v.literal('USD'),
  v.literal('EUR'),
  v.literal('GBP'),
  v.literal('INR'),
  v.literal('CAD'),
  v.literal('AUD'),
)

export const category = v.union(
  v.literal('food'),
  v.literal('groceries'),
  v.literal('transport'),
  v.literal('lodging'),
  v.literal('rent'),
  v.literal('utilities'),
  v.literal('subscriptions'),
  v.literal('shopping'),
  v.literal('health'),
  v.literal('education'),
  v.literal('entertainment'),
  v.literal('gifts'),
  v.literal('other'),
)

export const familyRelation = v.union(
  v.literal('partner'),
  v.literal('child'),
  v.literal('parent'),
  v.literal('sibling'),
  v.literal('grandparent'),
  v.literal('relative'),
  v.literal('other'),
)

// What an asset is (ASSET_KINDS in packages/shared/src/assets.ts).
export const assetKind = v.union(
  v.literal('cash'),
  v.literal('deposit'),
  v.literal('fund'),
  v.literal('stocks'),
  v.literal('retirement'),
  v.literal('gold'),
  v.literal('property'),
  v.literal('vehicle'),
  v.literal('crypto'),
  v.literal('valuables'),
  v.literal('other'),
)

// How an expense or payment was paid (PAYMENT_METHODS).
export const paymentMethod = v.union(v.literal('cash'), v.literal('upi'), v.literal('card'))
// What a mutation takes: a method, null to clear it, or left out to keep
// what the row has (older clients don't send it; see lib/input.ts).
export const paymentMethodArg = v.optional(v.union(paymentMethod, v.null()))

// A copy of one of the user's own categories, kept on each expense in it
// (see categories.ts, which keeps the copies current).
export const customCategory = v.object({
  id: v.id('categories'),
  name: v.string(),
  icon: v.string(),
  hue: v.string(),
})
export type CustomCategorySnapshot = Infer<typeof customCategory>

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false
const currenciesMatch: Same<Infer<typeof currency>, Currency> = true
const categoriesMatch: Same<Infer<typeof category>, Category> = true
const relationsMatch: Same<Infer<typeof familyRelation>, FamilyRelation> = true
void currenciesMatch
void categoriesMatch
const methodsMatch: Same<Infer<typeof paymentMethod>, PaymentMethod> = true
void relationsMatch
void methodsMatch
const assetKindsMatch: Same<Infer<typeof assetKind>, AssetKind> = true
void assetKindsMatch

// A group expense split some other way than equally: what each member owes
// (member id -> cents, adding up to the amount), plus what was typed into
// the form so it can be edited again. See packages/shared/src/split.ts.
export const groupSplit = v.object({
  mode: v.union(
    v.literal('exact'),
    v.literal('percent'),
    v.literal('shares'),
    v.literal('items'),
  ),
  owed: v.record(v.string(), v.number()),
  // Cents for 'exact', basis points for 'percent', counts for 'shares'.
  inputs: v.optional(v.record(v.string(), v.number())),
  // An itemised bill: its lines, and tax/tip spread over them.
  items: v.optional(
    v.array(
      v.object({ name: v.string(), amountCents: v.number(), memberIds: v.array(v.string()) }),
    ),
  ),
  extraCents: v.optional(v.number()),
})
export type GroupSplit = Infer<typeof groupSplit>

// Paid in another currency and converted into the group's: the amount as
// paid, and the rate used (group currency per unit of `currency`).
export const original = v.object({ amountCents: v.number(), currency, rate: v.number() })

export const tags = v.optional(v.array(v.string()))

export const frequency = v.union(
  v.literal('weekly'),
  v.literal('monthly'),
  v.literal('yearly'),
)

// What a form sends for an unequal split; the server works out `owed`.
export const groupSplitInput = v.object({
  mode: v.union(
    v.literal('exact'),
    v.literal('percent'),
    v.literal('shares'),
    v.literal('items'),
  ),
  inputs: v.optional(v.record(v.string(), v.number())),
  items: v.optional(
    v.array(
      v.object({ name: v.string(), amountCents: v.number(), memberIds: v.array(v.string()) }),
    ),
  ),
  extraCents: v.optional(v.number()),
})
export type GroupSplitInput = Infer<typeof groupSplitInput>
