import { categoryLabel } from '@settlr/shared/format'
import {
  CATEGORY_HUES,
  isCategory,
  type Category,
  type CustomCategory,
} from '@settlr/shared/schemas'

import type { Hue } from '@/theme/tokens'

/** Each category's label hue (System board: Label hues). */
export const CATEGORY_HUE: Record<Category, Hue> = {
  food: 'orange',
  groceries: 'green',
  transport: 'blue',
  lodging: 'violet',
  rent: 'teal',
  utilities: 'amber',
  subscriptions: 'blue',
  shopping: 'rose',
  health: 'red',
  education: 'teal',
  entertainment: 'rose',
  gifts: 'orange',
  other: 'gray',
}

/** An expense's category: a built-in one, and maybe one of someone's own. */
export type CategoryRef = { category: string; customCategory?: CustomCategory | null }

/**
 * How to show a category: its name, hue and icon (a built-in category, or a
 * CATEGORY_ICONS name for a custom one). A category this version doesn't
 * know (from a newer one) shows as 'other'.
 */
export function categoryLook({ category, customCategory }: CategoryRef): {
  name: string
  hue: Hue
  icon: { builtIn: Category } | { custom: string }
} {
  if (customCategory) {
    return {
      name: customCategory.name,
      hue: (CATEGORY_HUES as ReadonlyArray<string>).includes(customCategory.hue)
        ? (customCategory.hue as Hue)
        : 'gray',
      icon: { custom: customCategory.icon },
    }
  }
  const known = isCategory(category) ? category : 'other'
  return { name: categoryLabel(known), hue: CATEGORY_HUE[known], icon: { builtIn: known } }
}

/** The key totals and filters use: a custom category's id, or the built-in one. */
export { categoryKey } from '@settlr/shared/schemas'

// Words that give a category away, for the ✨ guess on Add expense. The
// first category with a match wins; anything else stays as picked.
const HINTS: Array<[Category, RegExp]> = [
  [
    'groceries',
    /\b(grocer\w*|supermarket|vegetables?|veggies|fruits?|milk|bigbasket|blinkit|zepto|dmart|instamart)\b/i,
  ],
  [
    'food',
    /\b(dinner|lunch|breakfast|brunch|food|chai|tea|coffee|cafe|snacks?|pizza|biryani|restaurant|meal|drinks?|beer|bar|swiggy|zomato|dessert|samosa|burger)\b/i,
  ],
  [
    'transport',
    /\b(cab|taxi|uber|ola|auto|metro|bus|train|flight|fuel|petrol|diesel|parking|toll|scooter|bike|rapido|airport)\b/i,
  ],
  ['rent', /\b(rent|deposit|landlord|lease)\b/i],
  ['lodging', /\b(hotel|villa|airbnb|hostel|stay|room|lodge|resort)\b/i],
  [
    'subscriptions',
    /\b(subscriptions?|netflix|spotify|prime|hotstar|youtube premium|icloud|membership|renewal)\b/i,
  ],
  [
    'health',
    /\b(doctor|clinic|hospital|medicines?|pharmacy|chemist|dentist|gym|physio|lab test|insurance)\b/i,
  ],
  ['education', /\b(course|tuition|school|college|fees|books?|udemy|coursera|exam)\b/i],
  ['gifts', /\b(gifts?|present|birthday)\b/i],
  ['shopping', /\b(clothes|shirt|shoes|jeans|amazon|flipkart|myntra|shopping|gadget|headphones)\b/i],
  [
    'utilities',
    /\b(electricity|power|water|gas|wifi|internet|broadband|phone|mobile|recharge|bill|maintenance)\b/i,
  ],
  [
    'entertainment',
    /\b(movie|cinema|concert|tickets?|show|game|games|party|club|parasailing|museum|streaming)\b/i,
  ],
]

/** A category the description suggests, or null. */
export function guessCategory(description: string): Category | null {
  for (const [category, pattern] of HINTS) if (pattern.test(description)) return category
  return null
}
