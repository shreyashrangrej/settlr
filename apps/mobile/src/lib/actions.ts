import { ConvexError } from 'convex/values'
import { isProMessage } from '@settlr/shared/pro'
import { router } from 'expo-router'
import { useState } from 'react'

import { toast } from '@/components/overlay'
import { Problem } from '@/lib/receipt-file'

/** What went wrong, in words: the server's message, or a network hint. */
export function errorText(error: unknown) {
  if (error instanceof ConvexError) {
    return typeof error.data === 'string' ? error.data : 'Something went wrong. Try again.'
  }
  if (error instanceof Problem) return error.message
  if (error instanceof TypeError) return 'Can’t reach Settlr. Check your connection.'
  if (error instanceof Error) {
    // Convex wraps server errors as "[CONVEX M(...)] ... Uncaught ConvexError: <message>".
    const match = /ConvexError: (.+?)(\n|$)/.exec(error.message)
    if (match) return match[1]!
    return 'Something went wrong. Try again.'
  }
  return 'Something went wrong. Try again.'
}

/** Says what went wrong in a snackbar, with a way to Settlr Pro when that's what's missing. */
export function toastError(error: unknown) {
  const text = errorText(error)
  toast(text, {
    tone: 'bad',
    action: isProMessage(text) ? { label: 'See Pro', onPress: () => router.push('/pro') } : undefined,
  })
}

/**
 * Runs a mutation with a pending flag; failures show a snackbar (and
 * resolve to undefined), successes the `success` message if given.
 */
export function useRun() {
  const [pending, setPending] = useState(false)
  async function run<T>(fn: () => Promise<T>, success?: string): Promise<T | undefined> {
    setPending(true)
    try {
      const result = await fn()
      if (success) toast(success)
      return result
    } catch (error) {
      toastError(error)
      return undefined
    } finally {
      setPending(false)
    }
  }
  return { pending, run }
}
