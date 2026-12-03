import type { Metadata } from 'next'
import { z } from 'zod'

import { Prefetched } from '#/components/prefetched'
import { parseSearch } from '#/lib/search'
import { prefetchQuery } from '#/server/convex.server'
import { api } from '@settlr/backend/convex/_generated/api'
import { ProView } from './view'

export const metadata: Metadata = { title: 'Settlr Pro · Settlr' }

type Props = { searchParams: Promise<Record<string, string | Array<string> | undefined>> }

const search = z.object({
  // Dodo's checkout sends people back with ?checkout=done.
  checkout: z.enum(['done']).optional().catch(undefined),
  // The landing page's Pro buttons pick monthly or yearly.
  interval: z.enum(['month', 'year']).default('year').catch('year'),
})

// SSR: full. Your plan, what Pro adds, and checkout or managing billing.
export default async function ProPage({ searchParams }: Props) {
  const { checkout, interval } = parseSearch(search, await searchParams)
  const status = await prefetchQuery(api.billing.status, {})
  return (
    <Prefetched queries={[status.entry]}>
      <ProView returned={checkout === 'done'} interval={interval} />
    </Prefetched>
  )
}
