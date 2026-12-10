import type { Metadata } from 'next'

import { ClientOnly } from '#/components/client-only'
import { PublicProviders } from '#/components/public-providers'
import { PageSkeleton } from '#/components/skeletons'
import { SettingsView } from './view'

export const metadata: Metadata = { title: 'Settings · Settlr' }

// Rendered in the browser only: preferences live in localStorage, so the
// server sends a skeleton in its place. Wrapped in `PublicProviders` so
// signed-out visitors still get QueryClientProvider while signed-in visitors
// reuse the root layout's already-mounted client.
export default function SettingsPage() {
  return (
    <PublicProviders>
      <ClientOnly fallback={<PageSkeleton />}>
        <SettingsView />
      </ClientOnly>
    </PublicProviders>
  )
}
