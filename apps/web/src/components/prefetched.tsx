'use client'

import { useMemo } from 'react'
import { useQueryClient } from '@tanstack/react-query'

/** A Convex query result fetched by a server component (see convex.server.ts). */
export type PrefetchedQuery = { queryKey: ReadonlyArray<unknown>; data: unknown }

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
    for (const { queryKey, data } of queries) {
      if (queryClient.getQueryData(queryKey) === undefined) {
        queryClient.setQueryData(queryKey, data)
      }
    }
  }, [queryClient, queries])
  return children
}
