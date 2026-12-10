'use client'

import { useContext } from 'react'

import { Providers } from '#/components/providers'
import { HasProvidersContext, useSession } from '#/components/session-provider'
import { Toaster } from '#/components/ui/sonner'

/**
 * Provides Convex + TanStack Query + Toaster on routes that can be visited
 * signed out (`/pay`, `/share`, `/bill`, `/settings`). When a signed-in viewer
 * navigates to one of these routes, `RootLayout` has already mounted
 * `Providers` inside `SignedInShell`, so this is a transparent pass-through
 * that preserves the live WebSocket and query cache.
 */
export function PublicProviders({ children }: { children: React.ReactNode }) {
  const hasProviders = useContext(HasProvidersContext)
  const session = useSession()
  if (hasProviders) return children
  return (
    <Providers session={session}>
      {children}
      <Toaster position="bottom-right" />
    </Providers>
  )
}
