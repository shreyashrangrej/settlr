import type { Metadata } from 'next'

import { ClientOnly } from '#/components/client-only'
import { BillView } from './view'

export const metadata: Metadata = { title: 'Claim your items · Settlr', robots: { index: false } }

type Props = { params: Promise<{ token: string }> }

// A shared bill: everyone at the table taps what they had, signed in or
// not. Loaded in the browser (who you are is remembered in this browser).
export default async function BillPage({ params }: Props) {
  const { token } = await params
  return (
    <ClientOnly>
      <BillView token={token} />
    </ClientOnly>
  )
}
