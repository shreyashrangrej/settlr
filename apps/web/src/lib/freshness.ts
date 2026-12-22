// The router keeps pages it loaded for a few minutes (`staleTimes` in
// next.config.ts), and loads some before you go there, each with the data
// from when the server made it. Data on screen is live, so that only
// matters for a page you haven't opened yet: change something, then open
// it, and it would show the old numbers until the live ones arrive.
//
// So the browser stamps each write in a cookie, which goes along with every
// page it asks for, and the server says which stamp it saw. A page that
// didn't see the latest one was asked for before that write: `Prefetched`
// leaves its data out, and those queries load live instead. Only this
// browser's clock is involved, never the server's.
//
// The first page a tab shows always uses what came with it, even if a write
// from the page before it lands meanwhile: it's as new as can be, and there's
// no live connection to wait for until it's on screen.

export const WRITE_COOKIE = 'settlr_wrote'

const stamped = new RegExp(`(?:^|; )${WRITE_COOKIE}=(\\d+)`)

let running = false

/** The first page is on screen and its live connection is starting. */
export function noteRunning() {
  running = true
}

function lastWrite() {
  if (typeof document === 'undefined') return 0
  return Number(stamped.exec(document.cookie)?.[1] ?? 0)
}

/** Something was just written from this browser (or its answer just came in). */
export function noteWrite() {
  // Always later than the last one, whatever the clock does.
  const stamp = Math.max(Date.now(), lastWrite() + 1)
  // Far longer than the router keeps a page.
  document.cookie = `${WRITE_COOKIE}=${stamp}; path=/; max-age=3600; samesite=lax`
}

/** Whether a page the server made having seen `wrote` could miss a write made here. */
export function mayMissWrite(wrote: number) {
  return running && wrote < lastWrite()
}
