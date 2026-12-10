'use client'

import { AppShell } from '#/components/app-shell'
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
  children,
}: {
  session: Session
  sidebarCollapsed: boolean
  children: React.ReactNode
}) {
  return (
    <Providers session={session}>
      <AppShell sidebarCollapsed={sidebarCollapsed}>{children}</AppShell>
      <Toaster position="bottom-right" />
    </Providers>
  )
}
