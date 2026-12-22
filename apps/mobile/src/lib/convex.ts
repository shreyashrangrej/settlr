import { ConvexReactClient } from 'convex/react'

import { patientSockets } from '@/lib/socket'

const url = process.env.EXPO_PUBLIC_CONVEX_URL
if (!url) {
  throw new Error(
    'EXPO_PUBLIC_CONVEX_URL is not set. Create apps/mobile/.env.local with the URLs from apps/web/.env.local (see the mobile app docs).',
  )
}
const deployment = url

/** A Convex client, talking to the same deployment as the web app. It connects once it's used. */
function open(session: string | null) {
  const { PatientSocket, hold, release, end } = patientSockets()
  const client = new ConvexReactClient(deployment, {
    // There's no page to leave on a phone, so no "unsaved changes" prompt.
    unsavedChangesWarning: false,
    webSocketConstructor: PatientSocket as unknown as typeof WebSocket,
  })
  return { session, client, hold, release, end }
}

export type Connection = ReturnType<typeof open>
let current: Connection | undefined
let outdated: Array<Connection> = []

/**
 * The connection for a session (its id; null when signed out), one each. The
 * app stays open when you sign out, and a client keeps what it has loaded and
 * whether it was waiting for a token, so the next person must never get the
 * last one's.
 */
export function connectionFor(session: string | null) {
  if (current?.session !== session) {
    if (current) outdated.push(current)
    current = undefined
  }
  return (current ??= open(session))
}

/** Whether this client is still the one in use: false once its session is over. */
export function isCurrent(client: Connection['client']) {
  return current?.client === client
}

/** Closes the ones for earlier sessions, once nothing on screen uses them. */
export function closeOutdated() {
  for (const { client, end } of outdated) {
    end()
    void client.close()
  }
  outdated = []
}
