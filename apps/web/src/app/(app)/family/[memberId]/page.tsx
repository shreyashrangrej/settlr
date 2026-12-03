import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { Prefetched } from '#/components/prefetched'
import { currentMonth } from '@settlr/shared/format'
import { personalSearchSchema } from '@settlr/shared/schemas'
import { parseSearch } from '#/lib/search'
import { prefetchQuery } from '#/server/convex.server'
import { api } from '@settlr/backend/convex/_generated/api'
import { FamilyMemberView } from './view'

type Props = {
  params: Promise<{ memberId: string }>
  searchParams: Promise<Record<string, string | Array<string> | undefined>>
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { memberId } = await params
  const month = parseSearch(personalSearchSchema, await searchParams).month || currentMonth()
  const { data } = await prefetchQuery(api.family.member, { memberId, month })
  return data ? { title: `${data.member.name} · Family · Settlr` } : {}
}

// SSR: full. One family member and what you spent on them in a month
// (`?month=`, like Personal, with the same list filters in the URL).
export default async function FamilyMemberPage({ params, searchParams }: Props) {
  const { memberId } = await params
  const thisMonth = currentMonth()
  const search = parseSearch(personalSearchSchema, await searchParams)
  const month = search.month || thisMonth
  const member = await prefetchQuery(api.family.member, { memberId, month })
  if (!member.data) notFound()
  return (
    <Prefetched queries={[member.entry]}>
      <FamilyMemberView memberId={memberId} month={month} thisMonth={thisMonth} search={search} />
    </Prefetched>
  )
}
