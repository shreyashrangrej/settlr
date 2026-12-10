'use client'

import { useState } from 'react'
import { ConvexBetterAuthProvider } from '@convex-dev/better-auth/react'
import { ConvexQueryClient } from '@convex-dev/react-query'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import {
  HasProvidersContext,
  SessionProvider,
  canGoBack,
  useSession,
  type Session,
} from '#/components/session-provider'
import { authClient } from '#/lib/auth-client'

export { canGoBack, useSession, type Session }

/**
 * Convex queries run through TanStack Query: server components prefetch
 * them with the visitor's token (src/server/convex.server.ts) and
 * <Prefetched> seeds the results here; in the browser each query becomes a
 * live WebSocket subscription, so pages update themselves after a mutation
 * or a change in another tab, with no refetching. `expectAuth` waits for the
 * auth token before running queries, so signed-in users never see a
 * signed-out flash. Signed out there's no token to wait for, so public
 * pages (a share, pay or bill link) run their queries straight away.
 */
export function Providers({
  session,
  children,
}: {
  session: Session
  children: React.ReactNode
}) {
  // One set of clients per browser tab (and per request during SSR).
  const [{ convexQueryClient, queryClient }] = useState(() => {
    const convexQueryClient = new ConvexQueryClient(process.env.NEXT_PUBLIC_CONVEX_URL, {
      expectAuth: Boolean(session.token),
    })
    // During SSR, anything not prefetched runs over HTTP as this user.
    if (session.token) convexQueryClient.serverHttpClient?.setAuth(session.token)
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: {
          queryKeyHashFn: convexQueryClient.hashFn(),
          queryFn: convexQueryClient.queryFn(),
        },
      },
    })
    convexQueryClient.connect(queryClient)
    return { convexQueryClient, queryClient }
  })

  return (
    <ConvexBetterAuthProvider
      client={convexQueryClient.convexClient}
      authClient={authClient}
      initialToken={session.token}
    >
      <QueryClientProvider client={queryClient}>
        <HasProvidersContext value={true}>
          <SessionProvider session={session}>{children}</SessionProvider>
        </HasProvidersContext>
      </QueryClientProvider>
    </ConvexBetterAuthProvider>
  )
}
