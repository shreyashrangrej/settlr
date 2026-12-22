'use client'

import { use, useMemo } from 'react'
import { useQueryClient } from '@tanstack/react-query'

import { mayMissWrite } from '#/lib/freshness'

/**
 * A Convex query result fetched by a server component (see convex.server.ts).
 * `wrote` is the browser's last write the server knew of (lib/freshness.ts).
 */
export type PrefetchedQuery = { queryKey: ReadonlyArray<unknown>; data: unknown; wrote: number }

/**
 * Seeds query results prefetched by a server component into TanStack Query
 * synchronously before its children render, so `useSuspenseQuery` / `useQuery`
 * find initial data on SSR and hydration without suspending or triggering an
 * extra server HTTP call.
 *
 * Note: `HydrationBoundary` defers updates for queries that already exist in
 * the cache (e.g. `groups.list` registered as pending by `SidebarContent` /
 * `Breadcrumbs` earlier in the same render tree) to a post-render effect,
 * causing `<main>`'s `useSuspenseQuery` to suspend. Checking
 * `getQueryData(...) === undefined` seeds pending/absent entries immediately
 * while leaving already-populated live Convex subscriptions untouched.
 *
 * The router may show a page it loaded a few minutes ago (or before you
 * went there). Results read before your last change here are left out, and
 * load live instead (lib/freshness.ts).
 */
export function Prefetched({
  queries,
  children,
}: {
  queries: Array<PrefetchedQuery>
  children: React.ReactNode
}) {
  'use no memo'
  const queryClient = useQueryClient()
  useMemo(() => {
    for (const { queryKey, data, wrote } of queries) {
      if (queryClient.getQueryData(queryKey) === undefined && !mayMissWrite(wrote)) {
        queryClient.setQueryData(queryKey, data)
      }
    }
  }, [queryClient, queries])
  return children
}

/**
 * `Prefetched` for results the server is still waiting on: the root layout
 * hands the sidebar's queries over as a promise, so the page's own start at
 * the same time instead of after them.
 */
export function PrefetchedPromise({
  queries,
  children,
}: {
  queries: Promise<Array<PrefetchedQuery>>
  children: React.ReactNode
}) {
  return <Prefetched queries={use(queries)}>{children}</Prefetched>
}
