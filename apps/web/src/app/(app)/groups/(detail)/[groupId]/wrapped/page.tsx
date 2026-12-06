import type { Metadata } from 'next'

import { Prefetched } from '#/components/prefetched'
import { prefetchQuery } from '#/server/convex.server'
import { api } from '@settlr/backend/convex/_generated/api'
import { WrappedView } from './view'

export const metadata: Metadata = { title: 'Wrapped · Settlr' }

type Props = { params: Promise<{ groupId: string }> }

// SSR: full. A look back at the group (a trip, or any group), worked out
// on the server from its expenses and kept live.
export default async function WrappedPage({ params }: Props) {
  const { groupId } = await params
  const wrapped = await prefetchQuery(api.trips.wrapped, { groupId })
  return (
    <Prefetched queries={[wrapped.entry]}>
      <WrappedView groupId={groupId} />
    </Prefetched>
  )
}
