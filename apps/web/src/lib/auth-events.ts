// Signing out happens in one tab, but every open tab holds a live connection
// of its own. The tab that signs out says so here, and the others leave too.

const CHANNEL = 'settlr-auth'

export function announceSignOut() {
  const channel = new BroadcastChannel(CHANNEL)
  channel.postMessage('signed-out')
  channel.close()
}

/** Calls back when another tab signs out. Returns how to stop listening. */
export function onSignOutElsewhere(callback: () => void) {
  const channel = new BroadcastChannel(CHANNEL)
  channel.onmessage = callback
  return () => channel.close()
}
