'use client'

import { useEffect } from 'react'
import { convexQuery } from '@convex-dev/react-query'
import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { Sparkles } from 'lucide-react'

import { useSession } from '#/components/providers'
import { Badge } from '#/components/ui/badge'
import { buttonVariants } from '#/components/ui/button'
import { isProMessage } from '#/lib/pro'
import {
  applyAccent,
  applyFont,
  applyFrame,
  applyTone,
  readAccent,
  readFont,
  readFrame,
  readTone,
} from '#/lib/theme'
import { cn } from '#/lib/utils'
import { api } from '@settlr/backend/convex/_generated/api'

// Bits of Settlr Pro shown around the app. The backend decides what Pro
// covers; these only label it and point to /pro.

/**
 * The viewer's plan: `pro` is null while it loads and for signed-out
 * viewers, so gates stay closed until it's known.
 */
export function usePlan() {
  const signedIn = useSession().user !== null
  // Uses the lightweight `billing.plan` query (reads only `subscriptions`),
  // so AI usage updates never re-render the shell or Pro gates.
  const { data } = useQuery({ ...convexQuery(api.billing.plan, {}), enabled: signedIn })
  return { pro: data ? data.pro : null }
}

/** The small "Pro" tag beside a feature only Pro has. */
export function ProBadge({ className }: { className?: string }) {
  return (
    <Badge className={cn('gap-1', className)}>
      <Sparkles />
      Pro
    </Badge>
  )
}

/** A link to the Pro page, for under a refusal or a locked control. */
export function UpgradeLink({ className, children }: { className?: string; children?: React.ReactNode }) {
  return (
    <Link href="/pro" className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), className)}>
      <Sparkles />
      {children ?? 'See Settlr Pro'}
    </Link>
  )
}

/** An error line that adds the upgrade link when Pro is what's missing. */
export function ProAwareError({ message }: { message: string }) {
  return (
    <span className="grid justify-items-start gap-2">
      <span>{message}</span>
      {isProMessage(message) && <UpgradeLink />}
    </span>
  )
}

/**
 * Accent colours, base tones, fonts and the frame style are Pro. Once the plan is known
 * to be free, choices saved in this browser (say, from before a downgrade)
 * go back to the defaults.
 */
export function ProAppearanceGuard() {
  const { pro } = usePlan()
  useEffect(() => {
    if (pro !== false) return
    if (readAccent() !== 'indigo') applyAccent('indigo')
    if (readFont() !== 'geist') applyFont('geist')
    if (readFrame() !== 'tint') applyFrame('tint')
    if (readTone() !== 'warm') applyTone('warm')
  }, [pro])
  return null
}
