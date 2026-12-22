'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ConvexQueryClient } from '@convex-dev/react-query'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ConvexProviderWithAuth } from 'convex/react'
import { askForToken } from '@settlr/shared/token'

import {
  HasProvidersContext,
  SessionProvider,
  canGoBack,
  useSession,
  type Session,
} from '#/components/session-provider'
import { authClient } from '#/lib/auth-client'
import { announceSignOut, onSignOutElsewhere } from '#/lib/auth-events'
import { noteRunning, noteWrite } from '#/lib/freshness'

export { canGoBack, useSession, type Session }

function makeClients(token: string | null) {
  const convexQueryClient = new ConvexQueryClient(process.env.NEXT_PUBLIC_CONVEX_URL, {
    expectAuth: Boolean(token),
    initialAuthTokenReuse: true,
  })
  // During SSR, anything not prefetched runs over HTTP as this user.
  if (token) convexQueryClient.serverHttpClient?.setAuth(token)
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        queryKeyHashFn: convexQueryClient.hashFn(),
        queryFn: convexQueryClient.queryFn(),
      },
    },
  })
  convexQueryClient.connect(queryClient)
  return { convexQueryClient, queryClient, signedIn: Boolean(token) }
}

type Clients = ReturnType<typeof makeClients>
let tabClients: Clients | undefined
let outdated: Clients | undefined

/**
 * One set of clients per request on the server, and one per browser tab,
 * kept out here rather than in React state: if anything below waits for data
 * while the first page is mounting, React throws that state away and starts
 * over, and each round would open another connection.
 *
 * Signing out loads the page afresh, but signing in doesn't: a tab that
 * showed a public page first (a share link, Settings) has clients that don't
 * wait for a token, and gets new ones.
 */
function getClients(token: string | null) {
  if (typeof window === 'undefined') return makeClients(token)
  if (tabClients && tabClients.signedIn !== Boolean(token)) {
    outdated = tabClients
    tabClients = undefined
  }
  return (tabClients ??= makeClients(token))
}

/**
 * Convex queries run through TanStack Query: server components prefetch
 * them with the visitor's token (src/server/convex.server.ts) and
 * <Prefetched> seeds the results here; in the browser each query becomes a
 * live WebSocket subscription, so pages update themselves after a mutation
 * or a change in another tab, with no refetching. `expectAuth` waits for the
 * auth token before running queries, so signed-in users never see a
 * signed-out flash. Signed out there's no token to wait for, so public
 * pages (a share, pay or bill link) run their queries straight away.
 *
 * The connection signs in once, with the token the page was rendered with
 * (`initialAuthTokenReuse`), and renews it shortly before it runs out.
 * Signing in again on every load, as Better Auth's own provider does, made
 * Convex run every query on the page a second time.
 */
export function Providers({
  session,
  children,
}: {
  session: Session
  children: React.ReactNode
}) {
  const [{ convexQueryClient, queryClient }] = useState(() => getClients(session.token))

  useEffect(noteRunning, [])

  // By now the page that used them is gone.
  useEffect(() => {
    void outdated?.convexQueryClient.convexClient.close()
    outdated = undefined
  }, [])

  // Notes when this tab writes something, so pages loaded before that don't
  // show their old numbers (lib/freshness.ts).
  useEffect(() => {
    let writing = 0
    return convexQueryClient.convexClient.subscribeToConnectionState((state) => {
      const now = state.inflightMutations + state.inflightActions
      if (now !== writing) noteWrite()
      writing = now
    })
  }, [convexQueryClient])

  return (
    <SessionProvider session={session}>
      <ConvexProviderWithAuth client={convexQueryClient.convexClient} useAuth={useServerSession}>
        <QueryClientProvider client={queryClient}>
          <HasProvidersContext value={true}>
            <SessionKeeper />
            {children}
          </HasProvidersContext>
        </QueryClientProvider>
      </ConvexProviderWithAuth>
    </SessionProvider>
  )
}

/**
 * How the Convex client signs in: with the session the server rendered the
 * page with, so there's nothing to ask first. A new token is fetched only
 * when Convex says the current one is about to run out.
 */
function useServerSession() {
  const { token: initialToken } = useSession()
  const token = useRef(initialToken)
  const fetchAccessToken = useCallback(
    async ({ forceRefreshToken }: { forceRefreshToken: boolean }) => {
      if (token.current && !forceRefreshToken) return token.current
      const fresh = await askForToken(
        () => authClient.convex.token({ fetchOptions: { throw: false } }),
        pause,
      )
      if (fresh) return (token.current = fresh)
      // The session itself has ended. Clear what's left of it (the page's
      // token outlives it in a cookie) and start over at the sign-in page.
      // Nothing to answer here: without a token, what's on this one would
      // fail first.
      await authClient.signOut().catch(() => {})
      announceSignOut()
      window.location.assign('/')
      return new Promise<null>(() => {})
    },
    [],
  )
  const isAuthenticated = initialToken !== null
  return useMemo(
    () => ({ isLoading: false, isAuthenticated, fetchAccessToken }),
    [isAuthenticated, fetchAccessToken],
  )
}

/** Waits `ms`, or less if the browser says it's back online. */
function pause(ms: number) {
  return new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer)
      window.removeEventListener('online', done)
      resolve()
    }
    const timer = setTimeout(done, ms)
    window.addEventListener('online', done)
  })
}

/** The bits of keeping a session that happen beside the page. */
function SessionKeeper() {
  const { token, minted } = useSession()

  // The server made the token for this page, and pages can't set cookies.
  // Fetch one, which does, or it would make another for every page to come.
  useEffect(() => {
    if (token && minted) void authClient.convex.token({ fetchOptions: { throw: false } }).catch(() => {})
  }, [token, minted])

  // A full page load, so nothing of the account stays in memory.
  useEffect(() => {
    if (token) return onSignOutElsewhere(() => window.location.assign('/'))
  }, [token])

  return null
}
