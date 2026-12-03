import type { Metadata } from 'next'

import { Prefetched } from '#/components/prefetched'
import { currentMonth } from '@settlr/shared/format'
import { monthSearchSchema } from '@settlr/shared/schemas'
import { parseSearch } from '#/lib/search'
import { prefetchQuery } from '#/server/convex.server'
import { api } from '@settlr/backend/convex/_generated/api'
import { FamilyView } from './view'

export const metadata: Metadata = { title: 'Family · Settlr' }

type Props = { searchParams: Promise<Record<string, string | Array<string> | undefined>> }

// SSR: full. Your family members and what you spent on each in a month
// (`?month=2026-09`; none means this month, resolved here on the server).
export default async function FamilyPage({ searchParams }: Props) {
  const thisMonth = currentMonth()
  const month = parseSearch(monthSearchSchema, await searchParams).month || thisMonth
  const overview = await prefetchQuery(api.family.overview, { month })
  return (
    <Prefetched queries={[overview.entry]}>
      <FamilyView month={month} thisMonth={thisMonth} />
    </Prefetched>
  )
}
