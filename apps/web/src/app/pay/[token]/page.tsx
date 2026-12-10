import type { Metadata } from 'next'

import { Prefetched } from '#/components/prefetched'
import { PublicProviders } from '#/components/public-providers'
import { prefetchPublicQuery } from '#/server/convex.server'
import { api } from '@settlr/backend/convex/_generated/api'
import { PayLinkView } from './view'

export const metadata: Metadata = { title: 'Pay · Settlr', robots: { index: false } }

type Props = { params: Promise<{ token: string }> }

// SSR: full. What someone owes, behind the link they were sent (on WhatsApp,
// say): no sign-in required. Prefetched unauthenticated on the server so mobile
// visitors see the full breakdown immediately, then stays live over WebSocket.
export default async function PayPage({ params }: Props) {
  const { token } = await params
  const payLink = await prefetchPublicQuery(api.payLinks.get, { token })
  return (
    <PublicProviders>
      <Prefetched queries={[payLink.entry]}>
        <PayLinkView token={token} />
      </Prefetched>
    </PublicProviders>
  )
}
