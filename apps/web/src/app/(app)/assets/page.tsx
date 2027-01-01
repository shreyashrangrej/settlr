import type { Metadata } from 'next'

import { Prefetched } from '#/components/prefetched'
import { prefetchQuery } from '#/server/convex.server'
import { mainCurrency } from '@settlr/shared/assets'
import { todayIsoDate } from '@settlr/shared/format'
import { api } from '@settlr/backend/convex/_generated/api'
import { AssetsView } from './view'

export const metadata: Metadata = { title: 'Assets · Settlr' }

// SSR: full. Everything you own, and its total over the last year. Worth
// what it is today (UTC; the view moves to the viewer's own day).
export default async function AssetsPage() {
  const today = todayIsoDate()
  const overview = await prefetchQuery(api.assets.overview, { today })
  const history = await prefetchQuery(api.assets.history, {
    today,
    currency: mainCurrency([...overview.data.assets, ...overview.data.banks]),
    months: 12,
  })
  return (
    <Prefetched queries={[overview.entry, history.entry]}>
      <AssetsView today={today} />
    </Prefetched>
  )
}
