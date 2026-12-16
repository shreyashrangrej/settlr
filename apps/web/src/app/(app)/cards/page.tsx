import type { Metadata } from 'next'

import { Prefetched } from '#/components/prefetched'
import { todayIsoDate } from '@settlr/shared/format'
import { prefetchQuery } from '#/server/convex.server'
import { api } from '@settlr/backend/convex/_generated/api'
import { CardsView } from './view'

export const metadata: Metadata = { title: 'Credit cards · Settlr' }

// SSR: full. Your credit cards, each with its next bill so far and its
// last one. Bills depend on the date, so today (UTC) is resolved here and
// handed to the view, so the server and client agree.
export default async function CardsPage() {
  const today = todayIsoDate()
  const overview = await prefetchQuery(api.creditCards.overview, { today })
  return (
    <Prefetched queries={[overview.entry]}>
      <CardsView today={today} />
    </Prefetched>
  )
}
