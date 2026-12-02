import type { Metadata } from 'next'

import { assistantSearchSchema } from '@settlr/shared/schemas'
import { Prefetched } from '#/components/prefetched'
import { parseSearch } from '#/lib/search'
import { prefetchQuery } from '#/server/convex.server'
import { api } from '@settlr/backend/convex/_generated/api'
import { AssistantView } from './view'

export const metadata: Metadata = { title: 'AI Assistant · Settlr' }

// SSR: full. A chat that adds expenses from plain language ("Add tea
// personal expense 50"). Only whether the assistant is set up is prefetched;
// the conversation lives in the browser. `?prompt=` fills the message box.
type Props = { searchParams: Promise<Record<string, string | Array<string> | undefined>> }

export default async function AssistantPage({ searchParams }: Props) {
  const { prompt } = parseSearch(assistantSearchSchema, await searchParams)
  const status = await prefetchQuery(api.assistant.status, {})
  return (
    <Prefetched queries={[status.entry]}>
      <AssistantView prompt={prompt} />
    </Prefetched>
  )
}
