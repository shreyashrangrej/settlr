'use client'

import { useCallback, useMemo } from 'react'
import { useSearchParams } from 'next/navigation'
import { Search } from 'lucide-react'
import type { z } from 'zod'

import { useCustomCategories } from '#/components/categories-dialog'
import { SelectField, type Option } from '#/components/form-fields'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from '#/components/ui/input-group'
import { categoryLabel } from '@settlr/shared/format'
import { parseSearch, searchHref } from '#/lib/search'
import { cn } from '#/lib/utils'
import {
  CATEGORIES,
  LIST_STEP,
  type ExpenseFilter,
} from '@settlr/shared/schemas'

// The filter bar every expense list shares, as Gr8r Studio's list toolbar:
// a small search box, then the category, who paid (where more than one
// person can) and the sort as small selects, in one row above the list.
// The values live in the URL, so a filtered list is shareable and renders
// on the server.

const builtInOptions: Array<Option<string>> = [
  { value: 'all', label: 'All categories' },
  ...CATEGORIES.map((c) => ({ value: c, label: categoryLabel(c) })),
]

// Base UI treats an empty value as "nothing selected", so "anyone" (an
// empty `paidBy` in the URL) gets its own value here.
const ANYONE = 'anyone'

const sortOptions = [
  { value: 'date:desc', label: 'Newest first' },
  { value: 'date:asc', label: 'Oldest first' },
  { value: 'amount:desc', label: 'Largest first' },
  { value: 'amount:asc', label: 'Smallest first' },
] as const
type SortValue = (typeof sortOptions)[number]['value']

// The selects share a phone-wide row and take their own width from `sm`.
export const toolbarSelect = 'min-w-0 flex-1 sm:w-auto sm:flex-none'
const select = toolbarSelect

/** The filters, with `P` the `paidBy` values the list knows. */
type Filter<P extends string> = Omit<ExpenseFilter, 'paidBy'> & { paidBy: P | '' }

export function ExpenseFilters<P extends string>({
  value,
  onChange,
  payers,
  extra,
  placeholder = 'Search expenses',
}: {
  value: Filter<P>
  onChange: (patch: Partial<Filter<P>>) => void
  /** Who can have paid, as `paidBy` values; leave out where it's always you. */
  payers?: Array<Option<P>>
  /** More filters (a `SelectField` with `size="sm"` and `toolbarSelect`), after the category. */
  extra?: React.ReactNode
  placeholder?: string
}) {
  // Your own categories after the built-in ones.
  const custom = useCustomCategories()
  const categoryOptions = [
    ...builtInOptions,
    ...custom.map((c) => ({ value: c.id, label: c.name })),
  ]
  return (
    <form
      role="search"
      // SplitLayout lines its side column up with the table below this.
      data-slot="expense-toolbar"
      className="flex flex-wrap items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        const q = new FormData(event.currentTarget).get('q')
        onChange({ q: typeof q === 'string' ? q.trim() : '' })
      }}
    >
      <InputGroup className="h-8 w-full sm:h-6.5 sm:w-56">
        <InputGroupAddon className="pl-2.5 text-dim [&>svg:not([class*='size-'])]:size-3.5">
          <Search />
        </InputGroupAddon>
        <InputGroupInput
          className="sm:text-ui"
          // Keyed on the URL value so back/forward navigation resets the input.
          key={value.q}
          type="search"
          name="q"
          placeholder={placeholder}
          aria-label={placeholder}
          defaultValue={value.q}
        />
      </InputGroup>
      {/* Keeps Enter-to-submit working alongside Base UI Select's hidden text inputs. */}
      <button type="submit" className="sr-only" tabIndex={-1} aria-hidden="true" />
      <SelectField
        aria-label="Category"
        size="sm"
        className={select}
        value={value.category}
        onChange={(category) => onChange({ category })}
        options={categoryOptions}
      />
      {extra}
      {payers && (
        <SelectField<P | typeof ANYONE>
          aria-label="Paid by"
          size="sm"
          className={select}
          value={value.paidBy || ANYONE}
          onChange={(paidBy) => onChange({ paidBy: paidBy === ANYONE ? '' : (paidBy as P) })}
          options={[{ value: ANYONE, label: 'Anyone paid' }, ...payers]}
        />
      )}
      <SelectField
        aria-label="Sort"
        size="sm"
        className={cn(select, 'sm:ml-auto')}
        value={`${value.sort}:${value.order}` as SortValue}
        onChange={(next) => {
          const [sort, order] = next.split(':') as [ExpenseFilter['sort'], ExpenseFilter['order']]
          onChange({ sort, order })
        }}
        options={[...sortOptions]}
      />
    </form>
  )
}

type SearchValues = Record<string, string | number>

/**
 * URLs for a list page's search params: `search` tracks the live URL via
 * `useSearchParams()`, `hrefFor` builds a clean URL, and `update` / `replace`
 * update the URL shallowly with `history.replaceState` so changing a filter
 * or sort never triggers a redundant Next.js RSC server round trip.
 */
export function useListSearch<T extends SearchValues>(
  pathname: string,
  initial: T,
  defaults: Partial<T>,
  schema: z.ZodType<T>,
) {
  const searchParams = useSearchParams()
  const queryString = searchParams.toString()
  const search = useMemo(() => {
    if (!queryString) return schema.parse({})
    // Keep the first value for repeated params to match server `parseSearch`.
    const entries: Record<string, string> = {}
    for (const [key, val] of new URLSearchParams(queryString)) {
      if (!(key in entries)) entries[key] = val
    }
    return parseSearch(schema, entries)
  }, [schema, queryString])
  const hrefFor = useCallback(
    (next: T) => searchHref(pathname, next, defaults),
    [pathname, defaults],
  )
  const hasLimit = 'limit' in initial
  const reset = useMemo(
    () => (hasLimit ? { limit: LIST_STEP } : {}) as Partial<T>,
    [hasLimit],
  )
  const replace = useCallback((href: string) => {
    // Pass `null` (not `window.history.state`): Next.js 16's patched
    // `replaceState` treats any state with `__NA: true` as already handled and
    // skips updating `useSearchParams()`. Passing `null` lets Next copy its
    // internal router state and notify `useSearchParams()` without an RSC fetch.
    window.history.replaceState(null, '', href)
  }, [])
  const update = useCallback(
    (patch: Partial<T>) => replace(hrefFor({ ...search, ...reset, ...patch })),
    [replace, hrefFor, search, reset],
  )
  const clearHref = hrefFor({
    ...search,
    ...reset,
    q: '',
    category: 'all',
    paidBy: '',
  })
  const clear = useCallback(() => replace(clearHref), [replace, clearHref])
  return { search, hrefFor, update, replace, clearHref, clear }
}
