import { askForToken } from '@settlr/shared/token'
import { ConvexProviderWithAuth } from 'convex/react'
import { useEffect, useMemo, type ReactNode } from 'react'
import { AppState } from 'react-native'

import { authClient } from '@/lib/auth-client'
import { closeOutdated, connectionFor, isCurrent, type Connection } from '@/lib/convex'

/**
 * Convex, signed in as whoever this phone's session is for, with a client of
 * its own for each session. In place of Better Auth's own provider, which
 * counts you as signed out when it can't get a token: opened without a
 * connection, the app went blank as soon as there was one. This one keeps
 * asking (`askForToken`), and Convex doesn't connect again before it has one
 * (`hold`).
 */
export function ConvexAuthProvider({ children }: { children: ReactNode }) {
  const { data: session, isPending } = authClient.useSession()
  const connection = connectionFor(session?.session.id ?? null)
  // Runs after everything below has let go of the earlier one.
  useEffect(closeOutdated, [connection])

  const isAuthenticated = connection.session !== null
  const isLoading = isPending && !isAuthenticated
  const auth = useMemo(
    () => ({ isLoading, isAuthenticated, fetchAccessToken: () => fetchToken(connection) }),
    [isLoading, isAuthenticated, connection],
  )
  return (
    <ConvexProviderWithAuth client={connection.client} useAuth={() => auth}>
      {children}
    </ConvexProviderWithAuth>
  )
}

/** Never answers once the session is over: without a token, the lists still on screen would fail. */
async function fetchToken({ client, hold, release }: Connection): Promise<string | null> {
  const never = new Promise<never>(() => {})
  const held = hold()
  const token = await askForToken(
    () => authClient.convex.token({ fetchOptions: { throw: false } }),
    async (ms) => {
      await pause(ms)
      if (!isCurrent(client)) await never
    },
  )
  // Signed out meanwhile: the answer isn't for whoever is signed in now.
  if (!isCurrent(client)) return never
  if (token) {
    release(held)
    return token
  }
  // The session has ended. Clearing it here too takes the app to Welcome.
  await authClient.signOut().catch(() => {})
  return never
}

/** Waits `ms`, or less if the app is opened again meanwhile. */
function pause(ms: number) {
  return new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer)
      opened.remove()
      resolve()
    }
    const timer = setTimeout(done, ms)
    const opened = AppState.addEventListener('change', (state) => {
      if (state === 'active') done()
    })
  })
}
