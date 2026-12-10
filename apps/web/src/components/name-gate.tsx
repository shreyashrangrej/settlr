'use client'

import { AccountMenu } from '#/components/account-menu'
import { NameForm } from '#/components/name-form'
import { SiteHeader } from '#/components/site-header'
import { Toaster } from '#/components/ui/sonner'

/**
 * Shown in place of every page until a new email-code account provides a name.
 * Loaded dynamically from `RootLayout` only when `needsName` is true, so normal
 * anonymous visits to `/` don't download `AccountMenu` (Base UI Menu) or
 * `NameForm`.
 */
export function NameGate({ email }: { email: string }) {
  return (
    <>
      <SiteHeader account={<AccountMenu />} />
      <main className="app-shell">
        <NameForm email={email} />
      </main>
      <Toaster position="bottom-right" />
    </>
  )
}
