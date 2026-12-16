import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { Prefetched } from '#/components/prefetched'
import { cardSearchSchema } from '@settlr/shared/cards'
import { todayIsoDate } from '@settlr/shared/format'
import { parseSearch } from '#/lib/search'
import { prefetchQuery } from '#/server/convex.server'
import { api } from '@settlr/backend/convex/_generated/api'
import { CardView } from './view'

type Props = {
  params: Promise<{ cardId: string }>
  searchParams: Promise<Record<string, string | Array<string> | undefined>>
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { cardId } = await params
  const offset = parseSearch(cardSearchSchema, await searchParams).bill
  const { data } = await prefetchQuery(api.creditCards.statement, {
    cardId,
    today: todayIsoDate(),
    offset,
  })
  return data ? { title: `${data.card.name} · Credit cards · Settlr` } : {}
}

// SSR: full. One card and one of its bills (`?bill=-1` for the last one
// generated; none means the next one, still adding up). Today (UTC) is
// resolved here so the server and client agree.
export default async function CardPage({ params, searchParams }: Props) {
  const { cardId } = await params
  const today = todayIsoDate()
  const offset = parseSearch(cardSearchSchema, await searchParams).bill
  const statement = await prefetchQuery(api.creditCards.statement, { cardId, today, offset })
  if (!statement.data) notFound()
  return (
    <Prefetched queries={[statement.entry]}>
      <CardView cardId={cardId} today={today} offset={offset} />
    </Prefetched>
  )
}
