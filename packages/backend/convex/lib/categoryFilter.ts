import { v } from 'convex/values'

import { isCategory, type Category } from '@settlr/shared/schemas'
import type { Id } from '../_generated/dataModel'

/**
 * A list's category filter: 'all', a built-in category, or the id of one of
 * your own. A plain string, since it comes from the URL: anything else just
 * matches nothing.
 */
export const categoryFilterArg = v.string()

export function splitCategoryFilter(filter: string): {
  builtIn: Category | null
  custom: Id<'categories'> | null
} {
  if (filter === 'all') return { builtIn: null, custom: null }
  if (isCategory(filter)) return { builtIn: filter, custom: null }
  return { builtIn: null, custom: filter.slice(0, 64) as Id<'categories'> }
}
