'use client'

import dynamic from 'next/dynamic'

// Lazy-loaded root boundaries: Next.js emits their chunks only when the
// matching branch actually renders on the server (so `/` never downloads
// `AppShell`, Convex, TanStack Query, Base UI, or `NameForm`).
export const SignedInShellLoader = dynamic(
  () => import('./signed-in-shell').then((m) => m.SignedInShell),
  { ssr: true },
)

export const NameGateLoader = dynamic(
  () => import('./name-gate').then((m) => m.NameGate),
  { ssr: true },
)
