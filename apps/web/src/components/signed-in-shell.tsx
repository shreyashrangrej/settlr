'use client'

import { AppShell } from '#/components/app-shell'
import { PrefetchedPromise, type PrefetchedQuery } from '#/components/prefetched'
import { Providers } from '#/components/providers'
import type { Session } from '#/components/session-provider'
import { Toaster } from '#/components/ui/sonner'

/**
 * Heavy signed-in root tree (Convex + Better Auth + TanStack Query + AppShell
 * + Toaster). Loaded dynamically from `RootLayout` only when a viewer is
 * signed in, keeping these chunks out of the anonymous landing page.
 */
export function SignedInShell({
  session,
  sidebarCollapsed,
  shellQueries,
  children,
}: {
  session: Session
  sidebarCollapsed: boolean
  /** What the sidebar and top bar show (see `prefetchShell` in convex.server.ts). */
  shellQueries: Promise<Array<PrefetchedQuery>>
  children: React.ReactNode
}) {
  return (
    <Providers session={session}>
      <PrefetchedPromise queries={shellQueries}>
        <AppShell sidebarCollapsed={sidebarCollapsed}>{children}</AppShell>
      </PrefetchedPromise>
      <Toaster position="bottom-right" />
    </Providers>
  )
}
