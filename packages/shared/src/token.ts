/** What Better Auth's `convex.token()` answers. */
type Answer = { data: { token: string } | null; error: { status?: number } | null }

const MAX_WAIT_MS = 10_000

/**
 * A Convex token for the signed-in session, asked for until there's an
 * answer; null once the session itself has ended (a 401).
 *
 * Convex renews the token every few minutes and when the app opens, which
 * can be the moment there's no connection: a laptop that just woke up, a
 * phone in a tunnel. If it got none then, it would take you for signed out,
 * and every list on screen would fail. While it waits, what's there stays.
 *
 * `wait` pauses between tries, for `ms` or until the connection may be back.
 */
export async function askForToken(
  ask: () => Promise<Answer>,
  wait: (ms: number) => Promise<void>,
): Promise<string | null> {
  for (let ms = 1000; ; ms = Math.min(ms * 2, MAX_WAIT_MS)) {
    // Without a connection it throws.
    const { data, error } = await ask().catch((): Answer => ({ data: null, error: null }))
    if (data?.token) return data.token
    if (error?.status === 401) return null
    await wait(ms)
  }
}
