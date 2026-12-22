import { execFileSync } from 'node:child_process'
import type { NextConfig } from 'next'

// The commit this build is from, for /api/health and Settings: Vercel says
// which, otherwise git does; empty when neither knows.
function commitSha() {
  if (process.env.VERCEL_GIT_COMMIT_SHA) return process.env.VERCEL_GIT_COMMIT_SHA
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return ''
  }
}

const nextConfig: NextConfig = {
  // The browser tests build into their own folder (e2e/server.mjs), so they
  // never clash with `pnpm dev` or `pnpm build`.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  // The Better Auth component ships ESM that has to go through Next's
  // compiler rather than be required by Node directly. `@settlr/shared` and
  // `@settlr/backend` (its `optimistic.ts`) are TypeScript source from this
  // monorepo.
  transpilePackages: ['@convex-dev/better-auth', '@settlr/backend', '@settlr/shared'],
  reactCompiler: true,
  experimental: {
    turbopackRustReactCompiler: true,
    optimizePackageImports: ['@base-ui/react', '@settlr/shared'],
    // Pages the browser has already loaded are shown again at once for 5
    // minutes instead of being asked for each time. What's on them stays
    // live over Convex, so this only reuses the page around the data (see
    // `Prefetched` for data that changed in between). Pointing at a link
    // loads its whole page, so it's usually there by the click.
    staleTimes: { dynamic: 300, static: 300 },
    dynamicOnHover: true,
  },
  env: { NEXT_PUBLIC_COMMIT_SHA: commitSha() },
  poweredByHeader: false,
  async headers() {
    return [
      { source: '/:path*', headers: SECURITY_HEADERS },
      {
        source: '/favicon.svg',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
      {
        source: '/fonts/:file(.+\\.woff2)',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
      {
        source: '/fonts/:file(.+\\.css)',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=3600, stale-while-revalidate=86400' },
        ],
      },
    ]
  },
}

// Sent with every response. `frame-ancestors 'none'` keeps other sites from
// framing the app, above all the MCP consent page on /connect, where a
// framed "Approve" click would hand an attacker's client the account. A
// fuller script policy would need a nonce for the inline theme script.
const SECURITY_HEADERS = [
  {
    key: 'Content-Security-Policy',
    value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
  },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000' },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  },
]

export default nextConfig
