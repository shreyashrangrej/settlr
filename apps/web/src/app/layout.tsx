import type { Metadata, Viewport } from 'next'
import { Geist, Geist_Mono, IBM_Plex_Sans, Inter, Manrope } from 'next/font/google'
import { cookies } from 'next/headers'
import { Suspense } from 'react'

import { AppShell } from '#/components/app-shell'
import { NameForm } from '#/components/name-form'
import { NavigationProgress } from '#/components/navigation-progress'
import { Providers } from '#/components/providers'
import { Toaster } from '#/components/ui/sonner'
import { SIDEBAR_COOKIE } from '#/lib/sidebar'
import { themeInitScript } from '#/lib/theme'
import { getAuthSession } from '#/server/auth.server'

import '#/styles.css'

export const metadata: Metadata = {
  title: 'Settlr · Split shared expenses',
  description: 'Track shared expenses and settle up with the fewest payments.',
  icons: { icon: { url: '/favicon.svg', type: 'image/svg+xml' } },
}

// Gr8r Studio's type: Geist for the UI and Geist Mono for codes and key
// hints (`--font` and `--mono` in styles.css read these variables).
const geist = Geist({ subsets: ['latin'], variable: '--font-geist', display: 'swap' })
const geistMono = Geist_Mono({
  subsets: ['latin'],
  variable: '--font-geist-mono',
  display: 'swap',
})

// The other UI fonts, picked in Settings → Appearance (`data-font` swaps
// `--font`). Not preloaded: the browser only downloads a font once the page
// uses it.
const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap', preload: false })
const manrope = Manrope({
  subsets: ['latin'],
  variable: '--font-manrope',
  display: 'swap',
  preload: false,
})
const plex = IBM_Plex_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-plex',
  display: 'swap',
  preload: false,
})
const fontVariables = [geist, geistMono, inter, manrope, plex].map((font) => font.variable).join(' ')

export const viewport: Viewport = { width: 'device-width', initialScale: 1 }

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
  const sidebarCollapsed = (await cookies()).get(SIDEBAR_COOKIE)?.value === 'collapsed'

  return (
    // The theme script adds `.dark` to <html> before hydration, so its class
    // is expected to differ from the server render.
    <html lang="en" className={fontVariables} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body>
        {/* It reads the search params, which needs a Suspense boundary. */}
        <Suspense>
          <NavigationProgress />
        </Suspense>
        <Providers session={session}>
          <AppShell sidebarCollapsed={sidebarCollapsed}>
            {needsName ? <NameForm email={user.email} /> : children}
          </AppShell>
          <Toaster position="bottom-right" />
        </Providers>
      </body>
    </html>
  )
}
