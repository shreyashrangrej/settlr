import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { Prefetched } from '#/components/prefetched'
import { prefetchQuery } from '#/server/convex.server'
import { todayIsoDate } from '@settlr/shared/format'
import { api } from '@settlr/backend/convex/_generated/api'
import { AssetView } from './view'

type Props = { params: Promise<{ assetId: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { assetId } = await params
  const { data } = await prefetchQuery(api.assets.get, { assetId, today: todayIsoDate() })
  return data ? { title: `${data.asset.name} · Assets · Settlr` } : {}
}

// SSR: full. One asset and what it's been worth.
export default async function AssetPage({ params }: Props) {
  const { assetId } = await params
  const today = todayIsoDate()
  const asset = await prefetchQuery(api.assets.get, { assetId, today })
  if (!asset.data) notFound()
  return (
    <Prefetched queries={[asset.entry]}>
      <AssetView assetId={assetId} today={today} />
    </Prefetched>
  )
}
