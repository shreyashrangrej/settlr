import type { Metadata } from 'next'

import { Prefetched } from '#/components/prefetched'
import { currentMonth, todayIsoDate } from '@settlr/shared/format'
import { RECENT_ARGS } from '#/lib/dashboard'
import { prefetchQuery } from '#/server/convex.server'
import { api } from '@settlr/backend/convex/_generated/api'
import { DashboardView } from './view'

export const metadata: Metadata = { title: 'Dashboard · Settlr' }

// SSR: full. The signed-in home: one live summary of friends, groups and
// spending. Every query is prefetched in parallel on the server, and the
// month and date are read here so the server and client render the same day.
export default async function DashboardPage() {
  const month = currentMonth()
  const today = todayIsoDate()
  const groupsPromise = prefetchQuery(api.groups.list, {})
  // Chain QuickSplit's default active group off `groups.list` inside the same
  // parallel batch so it runs concurrently with `expenses.month` and avoids a
  // post-hydration client waterfall / layout jump.
  const quickSplitGroupPromise = groupsPromise.then((res) => {
    const firstActive = res.data.find((g) => !g.archived)
    return firstActive ? prefetchQuery(api.groups.get, { groupId: firstActive.id }) : null
  })
  const [friends, groups, recent, budgets, upcoming, quickSplitGroup] = await Promise.all([
    prefetchQuery(api.friends.list, {}),
    groupsPromise,
    prefetchQuery(api.expenses.month, { month, ...RECENT_ARGS }),
    prefetchQuery(api.budgets.list, {}),
    prefetchQuery(api.recurring.upcoming, { today, days: 30 }),
    quickSplitGroupPromise,
  ])
  const entries = [
    friends.entry,
    groups.entry,
    recent.entry,
    budgets.entry,
    upcoming.entry,
    ...(quickSplitGroup ? [quickSplitGroup.entry] : []),
  ]
  return (
    <Prefetched queries={entries}>
      <DashboardView month={month} today={today} />
    </Prefetched>
  )
}
