import type { Metadata } from 'next'

import { Prefetched } from '#/components/prefetched'
import { prefetchQuery } from '#/server/convex.server'
import { api } from '@settlr/backend/convex/_generated/api'
import { BanksView } from './view'

export const metadata: Metadata = { title: 'Bank accounts · Settlr' }

// SSR: full. Your bank accounts and what's in each.
export default async function BanksPage() {
  const banks = await prefetchQuery(api.banks.mine, {})
  return (
    <Prefetched queries={[banks.entry]}>
      <BanksView />
    </Prefetched>
  )
}
