import type { Metadata } from 'next'

import { Prefetched } from '#/components/prefetched'
import { PublicProviders } from '#/components/public-providers'
import { getAuthSession } from '#/server/auth.server'
import { prefetchPublicQuery, prefetchQuery } from '#/server/convex.server'
import { api } from '@settlr/backend/convex/_generated/api'
import { BillView } from './view'

export const metadata: Metadata = { title: 'Claim your items · Settlr', robots: { index: false } }

type Props = { params: Promise<{ token: string }> }

// SSR: full. A shared bill: everyone at the table taps what they had, signed
// in or not. Signed-in viewers prefetch authenticated (so `viewerMemberId`
// matches SSR), while anonymous guests prefetch unauthenticated with zero auth
// overhead.
export default async function BillPage({ params }: Props) {
  const { token } = await params
  const { token: authToken } = await getAuthSession()
  const bill = authToken
    ? await prefetchQuery(api.bills.get, { token })
    : await prefetchPublicQuery(api.bills.get, { token })
  return (
    <PublicProviders>
      <Prefetched queries={[bill.entry]}>
        <BillView token={token} />
      </Prefetched>
    </PublicProviders>
  )
}
