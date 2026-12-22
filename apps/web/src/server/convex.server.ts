import 'server-only'

import { ConvexHttpClient } from 'convex/browser'
import { cookies } from 'next/headers'
import { cache } from 'react'
import {
  getFunctionName,
  makeFunctionReference,
  type FunctionReference,
} from 'convex/server'

import type { PrefetchedQuery } from '#/components/prefetched'
import { WRITE_COOKIE } from '#/lib/freshness'
import { api } from '@settlr/backend/convex/_generated/api'
import { fetchAuthQuery } from './auth.server'

// Server components prefetch Convex queries here, as the signed-in user (or
// unauthenticated for public share/pay/bill links), and hand the results to
// <Prefetched> (src/components/prefetched.tsx), which hydrates them into the
// browser's TanStack Query cache. Components then read them with
// `useSuspenseQuery` / `useQuery(convexQuery(...))` as usual, and in the
// browser each one becomes a live subscription.

// One fetch per query and arguments per request, so a page and its
// `generateMetadata` can both ask. Keyed by strings: `cache` compares
// arguments by identity.
const run = cache((name: string, argsJson: string) =>
  fetchAuthQuery(makeFunctionReference<'query'>(name), JSON.parse(argsJson)),
)

const runPublic = cache((name: string, argsJson: string) =>
  new ConvexHttpClient(process.env.NEXT_PUBLIC_CONVEX_URL!).query(
    makeFunctionReference<'query'>(name),
    JSON.parse(argsJson),
  ),
)

/** The browser's last write as of this request (lib/freshness.ts). */
const wroteAt = cache(async () => Number((await cookies()).get(WRITE_COOKIE)?.value) || 0)

/**
 * Runs a Convex query for the page being rendered (as the signed-in user).
 * Returns its result and the entry to pass to <Prefetched>, keyed exactly
 * like `convexQuery()`.
 */
export async function prefetchQuery<Query extends FunctionReference<'query'>>(
  query: Query,
  args: Query['_args'],
): Promise<{ data: Query['_returnType']; entry: PrefetchedQuery }> {
  const name = getFunctionName(query)
  const [data, wrote] = await Promise.all([run(name, JSON.stringify(args)), wroteAt()])
  return { data, entry: { queryKey: ['convexQuery', name, args], data, wrote } }
}

/**
 * Runs a public (unauthenticated) Convex query for anonymous share/pay/bill
 * routes so they render complete HTML on the server without auth overhead or
 * a client-only waterfall.
 */
export async function prefetchPublicQuery<Query extends FunctionReference<'query'>>(
  query: Query,
  args: Query['_args'],
): Promise<{ data: Query['_returnType']; entry: PrefetchedQuery }> {
  const name = getFunctionName(query)
  const [data, wrote] = await Promise.all([runPublic(name, JSON.stringify(args)), wroteAt()])
  return { data, entry: { queryKey: ['convexQuery', name, args], data, wrote } }
}

/**
 * What the frame around every signed-in page shows: your groups and their
 * balances in the sidebar, the unread count and your plan. Pass the promise
 * on without awaiting it, so the page's own queries run alongside. One that
 * fails is left out and loads in the browser.
 */
export async function prefetchShell(): Promise<Array<PrefetchedQuery>> {
  const results = await Promise.allSettled([
    prefetchQuery(api.groups.list, {}),
    prefetchQuery(api.notifications.unreadCount, {}),
    prefetchQuery(api.billing.plan, {}),
  ])
  return results.flatMap((r) => (r.status === 'fulfilled' ? [r.value.entry] : []))
}
