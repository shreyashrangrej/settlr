'use client'

import { createContext, useContext, useEffect } from 'react'
import { usePathname } from 'next/navigation'

import type { AuthUser } from '#/lib/types'

export type Session = {
  token: string | null
  user: AuthUser | null
  /** The server made the token for this page load; the browser's cookie doesn't have it. */
  minted?: boolean
}

const SessionContext = createContext<Session>({ token: null, user: null })

/**
 * True when an ancestor `Providers` (Convex + TanStack Query) is already
 * mounted (e.g. from the signed-in root layout), so public routes that also
 * work signed out don't mount a second client when navigated to while signed in.
 */
export const HasProvidersContext = createContext(false)

/**
 * The signed-in user, from the root layout (null when signed out). It's
 * read on the server for every request, so the server and first client
 * render agree; `router.refresh()` loads it again.
 */
export function useSession() {
  return useContext(SessionContext)
}

// How many pages this tab has shown in the app, so the back button knows
// whether "back" stays inside it.
let pagesVisited = 0
export function canGoBack() {
  return pagesVisited > 1
}

function PageCounter() {
  const pathname = usePathname()
  useEffect(() => {
    pagesVisited += 1
  }, [pathname])
  return null
}

/** Lightweight session context with zero Convex/TanStack/Base UI dependencies. */
export function SessionProvider({
  session,
  children,
}: {
  session: Session
  children: React.ReactNode
}) {
  return (
    <SessionContext value={session}>
      <PageCounter />
      {children}
    </SessionContext>
  )
}
