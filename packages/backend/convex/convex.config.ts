import betterAuth from '@convex-dev/better-auth/convex.config'
import { defineApp } from 'convex/server'
import { v } from 'convex/values'

// Deployment env vars, set with `pnpm exec convex env set NAME=value`.
// Required ones fail the deploy when missing instead of breaking sign-in at
// runtime. Read them via `env` from `./_generated/server`.
const app = defineApp({
  env: {
    // Public origin of the web app, e.g. http://localhost:3000.
    SITE_URL: v.string(),
    // Other origins allowed to sign in, comma-separated, e.g.
    // http://localhost:3000 on a dev deployment whose SITE_URL is a
    // hosted site (email codes work there; Google returns to SITE_URL).
    // Add exp:// there too to sign in from the Android app in Expo Go (the
    // app's own settlr:// scheme is always trusted, see auth.ts).
    TRUSTED_ORIGINS: v.optional(v.string()),
    // Signs Better Auth sessions and tokens (`openssl rand -base64 32`).
    BETTER_AUTH_SECRET: v.string(),
    // Google sign-in is enabled only when both are set.
    GOOGLE_CLIENT_ID: v.optional(v.string()),
    GOOGLE_CLIENT_SECRET: v.optional(v.string()),
    // Without a Resend key, sign-in codes are written to the Convex logs
    // instead of being emailed (fine for local development only).
    RESEND_API_KEY: v.optional(v.string()),
    AUTH_EMAIL_FROM: v.optional(v.string()),
    // The assistant (/assistant) sends chat messages to this OpenRouter
    // model, which must support tool calling. It's off until both are set.
    OPENROUTER_API_KEY: v.optional(v.string()),
    OPENROUTER_MODEL: v.optional(v.string()),
    // Receipt scanning sends the photo to this OpenRouter model (it must
    // accept images). Falls back to OPENROUTER_MODEL.
    OPENROUTER_VISION_MODEL: v.optional(v.string()),
    // Forwarded emails: each user gets <token>@INBOUND_EMAIL_DOMAIN, and the
    // email provider posts them to /inbound-email with this secret in the
    // `x-inbound-secret` header. The inbox is off until both are set.
    INBOUND_EMAIL_DOMAIN: v.optional(v.string()),
    INBOUND_EMAIL_SECRET: v.optional(v.string()),
    // Settlr Pro, sold through Dodo Payments (billing.ts). Checkout is off
    // until the key and both product ids are set. The webhook key signs
    // what Dodo posts to /dodo/webhook. ENVIRONMENT is test_mode unless it
    // says live_mode. `scripts/dodo-setup.mjs` creates the products and the
    // webhook for a key and prints these.
    DODO_PAYMENTS_API_KEY: v.optional(v.string()),
    DODO_PAYMENTS_WEBHOOK_KEY: v.optional(v.string()),
    DODO_PAYMENTS_ENVIRONMENT: v.optional(v.string()),
    DODO_PRODUCT_PRO_MONTHLY: v.optional(v.string()),
    DODO_PRODUCT_PRO_YEARLY: v.optional(v.string()),
  },
})

app.use(betterAuth)

export default app
