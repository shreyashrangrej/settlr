import type { Metadata, Viewport } from 'next'
import { Geist, Geist_Mono } from 'next/font/google'
import { cookies } from 'next/headers'
import { Suspense } from 'react'

import { NavigationProgress } from '#/components/navigation-progress'
import { NameGateLoader, SignedInShellLoader } from '#/components/root-loaders'
import { SessionProvider } from '#/components/session-provider'
import { SiteHeader } from '#/components/site-header'
import { SIDEBAR_COOKIE } from '#/lib/sidebar'
import { themeInitScript } from '#/lib/theme'
import { getAuthSession } from '#/server/auth.server'
import { prefetchShell } from '#/server/convex.server'

import '#/styles.css'

export const metadata: Metadata = {
  title: 'Settlr · Split shared expenses',
  description: 'Track shared expenses and settle up with the fewest payments.',
  icons: { icon: { url: '/favicon.svg', type: 'image/svg+xml' } },
}

// Gr8r Studio's type: Geist for the UI and Geist Mono for codes and key
// hints (`--font` and `--mono` in styles.css read these variables). The six
// Pro fonts are self-hosted under `/fonts/*.css` and loaded on demand by
// `themeInitScript` / `applyFont()` (src/lib/theme.ts) so non-Pro users never
// pay the CSS or network cost of unused `@font-face` rules.
const geist = Geist({ subsets: ['latin'], variable: '--font-geist', display: 'swap' })
const geistMono = Geist_Mono({
  subsets: ['latin'],
  variable: '--font-geist-mono',
  display: 'swap',
})
const fontVariables = `${geist.variable} ${geistMono.variable}`

// Phone browsers tint their toolbar to match the page (`--bg` in
// styles.css, warm tone). It follows the system setting, which is the
// theme unless the viewer picked one.
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f9f8f6' },
    { media: '(prefers-color-scheme: dark)', color: '#161615' },
  ],
}

// The root layout renders the whole document on the server for every
// request. It resolves the auth session first, so SSR renders the right
// signed-in state (and the Convex client starts with the token). It isn't
// rendered again on client-side navigation; `router.refresh()` does.
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const session = await getAuthSession()
  const { user } = session
  // New email-code accounts have no name yet. Ask for it before showing any
  // page; the top bar stays so they can still sign out.
  const needsName = user !== null && user.name === ''
  const signedIn = user !== null && !needsName
  const sidebarCollapsed = signedIn
    ? (await cookies()).get(SIDEBAR_COOKIE)?.value === 'collapsed'
    : false

  const convexOrigins = [
    ...new Set(
      [process.env.NEXT_PUBLIC_CONVEX_URL, process.env.NEXT_PUBLIC_CONVEX_SITE_URL]
        .filter((u): u is string => Boolean(u))
        .flatMap((u) => {
          try {
            return [new URL(u).origin]
          } catch {
            return []
          }
        }),
    ),
  ]

  return (
    // The theme script adds `.dark` to <html> before hydration, so its class
    // is expected to differ from the server render.
    <html lang="en" className={fontVariables} suppressHydrationWarning>
      <head>
        {convexOrigins.map((origin) => (
          <link key={`pc-${origin}`} rel="preconnect" href={origin} crossOrigin="" />
        ))}
        {convexOrigins.map((origin) => (
          <link key={`dp-${origin}`} rel="dns-prefetch" href={origin} />
        ))}
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body>
        {/* It reads the search params, which needs a Suspense boundary. */}
        <Suspense>
          <NavigationProgress />
        </Suspense>
        {signedIn ? (
          <SignedInShellLoader
            session={session}
            sidebarCollapsed={sidebarCollapsed}
            shellQueries={prefetchShell()}
          >
            {children}
          </SignedInShellLoader>
        ) : (
          <SessionProvider session={session}>
            {needsName ? (
              <NameGateLoader email={user.email} />
            ) : (
              <>
                <SiteHeader />
                <main className="app-shell">{children}</main>
              </>
            )}
          </SessionProvider>
        )}
      </body>
    </html>
  )
}
