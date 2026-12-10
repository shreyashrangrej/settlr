import type { Metadata } from 'next'

import { Prefetched } from '#/components/prefetched'
import { PublicProviders } from '#/components/public-providers'
import { prefetchPublicQuery } from '#/server/convex.server'
import { api } from '@settlr/backend/convex/_generated/api'
import { SharedGroupView } from './view'

export const metadata: Metadata = { title: 'Shared group · Settlr', robots: { index: false } }

type Props = { params: Promise<{ token: string }> }

// SSR: full. A group's read-only page behind its share link: no sign-in,
// nothing to change. Prefetched unauthenticated on the server for immediate
// first paint, then hydrated into a live subscription.
export default async function SharePage({ params }: Props) {
  const { token } = await params
  const shared = await prefetchPublicQuery(api.groups.shared, { token })
  return (
    <PublicProviders>
      <Prefetched queries={[shared.entry]}>
        <SharedGroupView token={token} />
      </Prefetched>
    </PublicProviders>
  )
}
