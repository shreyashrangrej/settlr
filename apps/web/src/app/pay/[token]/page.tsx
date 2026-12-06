import type { Metadata } from 'next'

import { ClientOnly } from '#/components/client-only'
import { PayLinkView } from './view'

export const metadata: Metadata = { title: 'Pay · Settlr', robots: { index: false } }

type Props = { params: Promise<{ token: string }> }

// What someone owes, behind the link they were sent (on WhatsApp, say): no
// sign-in. Loaded in the browser, like the share page.
export default async function PayPage({ params }: Props) {
  const { token } = await params
  return (
    <ClientOnly>
      <PayLinkView token={token} />
    </ClientOnly>
  )
}
