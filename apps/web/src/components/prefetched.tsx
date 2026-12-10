'use client'

import { useMemo } from 'react'
import {
  HydrationBoundary,
  hashKey,
  useQueryClient,
  type DehydratedState,
} from '@tanstack/react-query'

/** A Convex query result fetched by a server component (see convex.server.ts). */
export type PrefetchedQuery = { queryKey: ReadonlyArray<unknown>; data: unknown }

/**
 * Hydrates query results prefetched by a server component into TanStack Query
 * via `HydrationBoundary`, so `useSuspenseQuery` / `useQuery` find initial data
 * on SSR and hydration without mutating the cache during render. Queries
 * already in the cache are left alone (`dataUpdatedAt: 0`), since live Convex
 * subscriptions are at least as fresh as the server snapshot.
 */
export function Prefetched({
  queries,
  children,
}: {
  queries: Array<PrefetchedQuery>
  children: React.ReactNode
}) {
  const queryClient = useQueryClient()
  const state = useMemo<DehydratedState>(() => {
    const hashFn = queryClient.getDefaultOptions().queries?.queryKeyHashFn ?? hashKey
    return {
      mutations: [],
      queries: queries.map(({ queryKey, data }) => ({
        queryKey,
        queryHash: hashFn(queryKey),
        dehydratedAt: 0,
        state: {
          data,
          dataUpdateCount: 1,
          dataUpdatedAt: 0,
          error: null,
          errorUpdateCount: 0,
          errorUpdatedAt: 0,
          fetchFailureCount: 0,
          fetchFailureReason: null,
          fetchMeta: null,
          isInvalidated: false,
          status: 'success',
          fetchStatus: 'idle',
        },
      })),
    }
  }, [queryClient, queries])

  return <HydrationBoundary state={state}>{children}</HydrationBoundary>
}
