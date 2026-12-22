import 'server-only'

import { convexBetterAuthNextJs } from '@convex-dev/better-auth/nextjs'
import { JWT_COOKIE_NAME } from '@convex-dev/better-auth/plugins'
import { getSessionCookie } from 'better-auth/cookies'
import { ConvexError } from 'convex/values'
import { headers } from 'next/headers'
import { unstable_rethrow } from 'next/navigation'
import { cache } from 'react'

import type { AuthUser } from '#/lib/types'

// Server half of Better Auth. `handler` proxies /api/auth/* to the Better
// Auth routes on the Convex deployment (so session cookies stay first-party),
// `getToken` reads the Convex JWT for the current request's session, and
// `fetchAuthQuery` runs a Convex query as the signed-in user. The
// `server-only` import fails the build if this reaches a client bundle.
//
// The JWT is cached in the `convex_jwt` cookie Better Auth sets at sign-in
// and whenever the browser fetches a token, so rendering a page doesn't
// mint one with a round trip to Convex each time. A cached token that a
// query rejects for any reason other than the app's own errors is replaced
// with a fresh one and the query retried.
export const { handler, getToken, fetchAuthQuery } = convexBetterAuthNextJs({
  convexUrl: process.env.NEXT_PUBLIC_CONVEX_URL!,
  convexSiteUrl: process.env.NEXT_PUBLIC_CONVEX_SITE_URL!,
  jwtCache: {
    enabled: true,
    // Errors the app throws itself (ConvexError) won't change with a new
    // token, so they're not retried.
    isAuthError: (error) => error instanceof ConvexError,
  },
})

// The user fields Better Auth puts in the Convex JWT. The token is the one
// cached in the cookie, so a name change shows up once it's replaced
// (`updateName` in lib/auth-client.ts fetches a new one). The token comes
// straight from our auth backend, so it's decoded, not verified; only use
// this for display, never for authorization.
function userFromToken(token: string): AuthUser {
  const payload = token.split('.')[1] ?? ''
  const claims: Record<string, unknown> = JSON.parse(
    Buffer.from(payload, 'base64url').toString('utf8'),
  )
  return {
    name: typeof claims.name === 'string' ? claims.name.trim() : '',
    email: typeof claims.email === 'string' ? claims.email : '',
  }
}

export type AuthSession = {
  token: string | null
  user: AuthUser | null
  /** The token was made for this request, so it isn't in the browser's cookie. */
  minted: boolean
}

const SIGNED_OUT: AuthSession = { token: null, user: null, minted: false }

/**
 * The Convex auth token for this request's session and the signed-in user,
 * or nulls when signed out. Cached per request, so the root layout, the
 * signed-in layout and pages can all ask.
 */
export const getAuthSession = cache(async (): Promise<AuthSession> => {
  try {
    // `@convex-dev/better-auth`'s `getToken()` falls back to a server-to-server
    // HTTP call to Convex whenever `convex_jwt` is absent — even on completely
    // anonymous requests with no session cookie. Short-circuit immediately when
    // neither a Better Auth session cookie nor a cached Convex JWT is present.
    const reqHeaders = await headers()
    const cachedToken = getSessionCookie(reqHeaders, { cookieName: JWT_COOKIE_NAME })
    if (getSessionCookie(reqHeaders) === null && cachedToken === null) return SIGNED_OUT

    const token = (await getToken()) ?? null
    if (!token) return SIGNED_OUT
    return { token, user: userFromToken(token), minted: token !== cachedToken }
  } catch (error) {
    // Next.js signals dynamic rendering (and redirects) with errors of its
    // own; let those through.
    unstable_rethrow(error)
    // An unreachable auth backend shouldn't take the whole site down;
    // render signed out instead.
    console.error('Could not load the auth session', error)
    return SIGNED_OUT
  }
})
