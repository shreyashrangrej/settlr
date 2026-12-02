import 'server-only'

import { createHash } from 'node:crypto'

// Server half of the MCP endpoint (src/app/api/mcp/route.ts) and the OAuth
// discovery documents MCP clients read before connecting. Better Auth, on
// the Convex deployment, is the authorization server (see `mcpBridge` in
// convex/auth.ts).

const convexSiteUrl = process.env.NEXT_PUBLIC_CONVEX_SITE_URL!

export const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Mcp-Protocol-Version, Mcp-Session-Id',
  'Access-Control-Expose-Headers': 'WWW-Authenticate',
}

// An agent sends bursts of requests with the same access token, so each
// exchanged JWT is reused for a minute (or until it expires, if sooner).
// Kept short: disconnecting an app in Settings revokes its access token, and
// a cached JWT outlives that by at most this long.
const CACHE_MS = 60_000
const CACHE_SIZE = 500
const cache = new Map<string, { token: string; until: number }>()

// Seconds since the epoch the JWT stops being valid, from its `exp` claim.
function expiresAt(jwt: string) {
  try {
    const claims: unknown = JSON.parse(
      Buffer.from(jwt.split('.')[1] ?? '', 'base64url').toString('utf8'),
    )
    const exp = typeof claims === 'object' && claims !== null ? (claims as { exp?: unknown }).exp : null
    return typeof exp === 'number' ? exp * 1000 : 0
  } catch {
    return 0
  }
}

/**
 * The Convex JWT for an MCP client's `Authorization: Bearer` header, or null
 * when the token is missing, unknown or expired (the client then signs in
 * again). Throws when the auth backend can't be reached.
 */
export async function convexTokenForMcp(authorization: string | null): Promise<string | null> {
  if (!authorization || !/^Bearer\s+\S+$/i.test(authorization)) return null
  const key = createHash('sha256').update(authorization).digest('base64url')
  const now = Date.now()
  const cached = cache.get(key)
  if (cached && cached.until > now) return cached.token
  cache.delete(key)

  const response = await fetch(`${convexSiteUrl}/api/auth/mcp/convex-token`, {
    headers: { authorization },
    cache: 'no-store',
  })
  if (response.status === 401) return null
  if (!response.ok) throw new Error(`MCP token exchange failed: ${response.status}`)
  const body: unknown = await response.json()
  const token = typeof body === 'object' && body !== null ? (body as { token?: unknown }).token : null
  if (typeof token !== 'string') return null

  // Leave a margin so a token never expires mid-request.
  const until = Math.min(now + CACHE_MS, expiresAt(token) - 30_000)
  if (until > now) {
    // A Map iterates in insertion order: drop the oldest when full.
    if (cache.size >= CACHE_SIZE) cache.delete(cache.keys().next().value!)
    cache.set(key, { token, until })
  }
  return token
}

/** A Better Auth discovery document (under /api/auth/.well-known), with CORS. */
export async function authMetadata(name: 'oauth-authorization-server' | 'oauth-protected-resource') {
  const response = await fetch(`${convexSiteUrl}/api/auth/.well-known/${name}`, {
    cache: 'no-store',
  })
  return new Response(response.body, {
    status: response.status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json',
      'Cache-Control': 'public, max-age=300',
    },
  })
}
