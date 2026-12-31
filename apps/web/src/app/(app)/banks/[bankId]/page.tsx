import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { Prefetched } from '#/components/prefetched'
import { prefetchQuery } from '#/server/convex.server'
import { LIST_STEP } from '@settlr/shared/schemas'
import { api } from '@settlr/backend/convex/_generated/api'
import { BankView } from './view'

type Props = { params: Promise<{ bankId: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { bankId } = await params
  const { data } = await prefetchQuery(api.banks.activity, { bankId, limit: LIST_STEP })
  return data ? { title: `${data.bank.name} · Bank accounts · Settlr` } : {}
}

// SSR: full. One bank account and the latest things paid from it.
export default async function BankPage({ params }: Props) {
  const { bankId } = await params
  const activity = await prefetchQuery(api.banks.activity, { bankId, limit: LIST_STEP })
  if (!activity.data) notFound()
  return (
    <Prefetched queries={[activity.entry]}>
      <BankView bankId={bankId} />
    </Prefetched>
  )
}
