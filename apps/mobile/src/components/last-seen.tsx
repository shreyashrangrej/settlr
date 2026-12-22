import { useConvexConnectionState, useQuery } from 'convex/react'
import { getFunctionName, type FunctionArgs, type FunctionReference, type FunctionReturnType } from 'convex/server'
import Constants from 'expo-constants'
import { createContext, use, useEffect, useMemo, useState, type ReactNode } from 'react'

import { openLastSeen, type LastSeen } from '@/lib/last-seen'
import { savedFile } from '@/lib/saved-file'

const LastSeenContext = createContext<LastSeen | null>(null)

/** Keeps what the signed-in user last saw on the phone (lib/last-seen.ts); signing out deletes it. */
export function LastSeenProvider({ user, children }: { user: string | null; children: ReactNode }) {
  const seen = useMemo(
    () => (user ? openLastSeen(savedFile, user, Constants.expoConfig?.version ?? '') : null),
    [user],
  )
  useEffect(() => {
    if (!seen) savedFile.clear()
    return () => seen?.close()
  }, [seen])
  return <LastSeenContext value={seen}>{children}</LastSeenContext>
}

/**
 * `useQuery` that starts from the last answer this phone got, until the live
 * one is in. For what the app opens on; `undefined` on a first start.
 */
export function useLastSeenQuery<Query extends FunctionReference<'query'>>(
  query: Query,
  args: FunctionArgs<Query>,
): FunctionReturnType<Query> | undefined {
  const seen = use(LastSeenContext)
  const live = useQuery(query, args as never) as FunctionReturnType<Query> | undefined
  const name = getFunctionName(query)
  const key = JSON.stringify(args)
  useEffect(() => {
    if (live !== undefined) seen?.set(name, key, live)
  }, [key, live, name, seen])
  return live !== undefined ? live : (seen?.get(name, key) as FunctionReturnType<Query> | undefined)
}

/** True once there's been no connection for a few seconds, so what's on screen may be old. */
export function useOffline() {
  const { isWebSocketConnected } = useConvexConnectionState()
  const [offline, setOffline] = useState(false)
  useEffect(() => {
    if (isWebSocketConnected) {
      setOffline(false)
      return
    }
    const timer = setTimeout(() => setOffline(true), 4000)
    return () => clearTimeout(timer)
  }, [isWebSocketConnected])
  return offline
}
