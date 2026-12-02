import { env } from '../_generated/server'

// Signed links: an HMAC over a purpose and some values, so an http route can
// trust a link the backend handed out (a receipt to view, a digest to
// unsubscribe from) without a session. The purpose keeps a signature for one
// kind of link from working for another.

const encoder = new TextEncoder()

function base64url(bytes: ArrayBuffer) {
  let binary = ''
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function key() {
  const secret = env.BETTER_AUTH_SECRET
  if (!secret) throw new Error('BETTER_AUTH_SECRET is not set')
  return await crypto.subtle.importKey(
    'raw',
    encoder.encode(`settlr-links:${secret}`),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
}

/** The signature for `values` under `purpose`. */
export async function sign(purpose: string, ...values: Array<string>) {
  const message = encoder.encode([purpose, ...values].join('\n'))
  return base64url(await crypto.subtle.sign('HMAC', await key(), message))
}

/** Whether `signature` is `sign(purpose, ...values)`, compared in constant time. */
export async function verify(signature: string, purpose: string, ...values: Array<string>) {
  return sameText(signature, await sign(purpose, ...values))
}

/** Compares two strings without leaking where they differ through timing. */
export function sameText(a: string, b: string) {
  const left = encoder.encode(a)
  const right = encoder.encode(b)
  let diff = left.length ^ right.length
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    diff |= (left[i] ?? 0) ^ (right[i] ?? 0)
  }
  return diff === 0
}
