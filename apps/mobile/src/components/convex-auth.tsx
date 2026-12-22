import { askForToken } from '@settlr/shared/token'
import { ConvexProviderWithAuth } from 'convex/react'
import { useCallback, useMemo, type ReactNode } from 'react'
import { AppState } from 'react-native'

import { authClient } from '@/lib/auth-client'
import { convex } from '@/lib/convex'
import { hold, release } from '@/lib/socket'

/**
 * Convex, signed in as whoever this phone's session is for. In place of
 * Better Auth's own provider, which counts you as signed out when it can't
 * get a token: opened without a connection, the app went blank as soon as
 * there was one. This one keeps asking (`askForToken`), and Convex doesn't
 * connect again before it has one (`hold`).
 */
export function ConvexAuthProvider({ children }: { children: ReactNode }) {
  return (
    <ConvexProviderWithAuth client={convex} useAuth={usePhoneSession}>
      {children}
    </ConvexProviderWithAuth>
  )
}

function usePhoneSession() {
  const { data: session, isPending } = authClient.useSession()
  const sessionId = session?.session.id
  const fetchAccessToken = useCallback(
    async () => {
      const held = hold()
      const token = await askForToken(
        () => authClient.convex.token({ fetchOptions: { throw: false } }),
        pause,
      )
      if (token) {
        release(held)
        return token
      }
      // The session has ended. Checking it says so to the root layout, which
      // goes to Welcome. Nothing to answer here: without a token, the lists
      // still on screen would fail before that.
      authClient.$store.notify('$sessionSignal')
      return new Promise<null>(() => {})
    },
    // Another session signs in anew.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sessionId],
  )
  const isAuthenticated = sessionId !== undefined
  const isLoading = isPending && !isAuthenticated
  return useMemo(
    () => ({ isLoading, isAuthenticated, fetchAccessToken }),
    [isLoading, isAuthenticated, fetchAccessToken],
  )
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
