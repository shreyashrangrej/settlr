'use client'

import { useState } from 'react'
import { convexQuery, useConvexAction } from '@convex-dev/react-query'
import { useSuspenseQuery } from '@tanstack/react-query'
import type { FunctionReturnType } from 'convex/server'
import { Check, CreditCard, Sparkles } from 'lucide-react'

import { ClientOnly } from '#/components/client-only'
import { PageIcon } from '#/components/expense-page'
import { useAction } from '#/components/ledger'
import { PageHeader } from '#/components/page-header'
import { Alert, AlertDescription, AlertTitle } from '#/components/ui/alert'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import { Card, CardDescription, CardHeader, CardTitle } from '#/components/ui/card'
import { Progress } from '#/components/ui/progress'
import { Spinner } from '#/components/ui/spinner'
import { Tabs, TabsList, TabsTrigger } from '#/components/ui/tabs'
import { FREE_FEATURES, PRO_FEATURES, PRO_PRICES, type ProInterval } from '#/lib/pro'
import { cn } from '#/lib/utils'
import { formatDate } from '@settlr/shared/format'
import { api } from '@settlr/backend/convex/_generated/api'

type Status = FunctionReturnType<typeof api.billing.status>

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/**
 * Settlr Pro: your plan, Free and Pro side by side, checkout (Dodo's hosted
 * page) and the billing portal. Pro turns on from Dodo's webhook, so after
 * checkout (`returned`) this waits for the live status to flip.
 */
export function ProView({ returned, interval }: { returned: boolean; interval: ProInterval }) {
  const { data: status } = useSuspenseQuery(convexQuery(api.billing.status, {}))
  const portal = useConvexAction(api.billing.portal)
  const manage = useAction(
    async () => {
      window.location.href = await portal({ origin: window.location.origin })
    },
    { toastErrors: true },
  )

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        media={
          <PageIcon>
            <Sparkles />
          </PageIcon>
        }
        title="Settlr Pro"
        description="Splitting and settling up are free, with no limit on expenses. Pro adds AI, automation and the extras."
        actions={
          status.canManage && (
            <Button variant="outline" disabled={manage.pending} onClick={() => void manage.run()}>
              {manage.pending ? <Spinner /> : <CreditCard />}
              Manage billing
            </Button>
          )
        }
      />

      {returned && !status.pro && (
        <Alert className="mb-4" role="status">
          <Spinner />
          <AlertTitle>Confirming your payment…</AlertTitle>
          <AlertDescription>
            Pro turns on here as soon as the payment is confirmed, usually within a few seconds.
            You can keep using Settlr meanwhile.
          </AlertDescription>
        </Alert>
      )}

      {status.pro ? <CurrentPlan status={status} /> : <Lapsed status={status} />}

      <div className="grid gap-4 md:grid-cols-2">
        <FreeCard status={status} />
        <ProCard status={status} initial={interval} />
      </div>
    </div>
  )
}

function CurrentPlan({ status }: { status: Status }) {
  const sub = status.subscription
  let line = 'You have every Pro feature.'
  if (sub?.complimentary) line = 'Given to you by the Settlr team. Enjoy!'
  else if (sub && (sub.cancelAtPeriodEnd || sub.status === 'cancelled')) {
    line = `Cancelled: Pro stays on until ${formatDate(day(sub.periodEnd))}, then you’re back on Free. Nothing you made is deleted.`
  } else if (sub && sub.periodEnd) {
    line = `Billed ${sub.interval === 'year' ? 'yearly' : 'monthly'}; renews on ${formatDate(day(sub.periodEnd))}.`
  }
  return (
    <Alert className="mb-4 border-primary/30 bg-primary-soft">
      <Sparkles />
      <AlertTitle>You’re on Settlr Pro</AlertTitle>
      <AlertDescription>{line}</AlertDescription>
    </Alert>
  )
}

function Lapsed({ status }: { status: Status }) {
  const sub = status.subscription
  if (!sub || sub.access) return null
  const message =
    sub.status === 'on_hold'
      ? 'Your last payment didn’t go through, so Pro is paused. Update your card in Manage billing to turn it back on.'
      : sub.status === 'failed'
        ? 'That payment didn’t go through. You can try again below.'
        : 'Your Pro subscription has ended. Everything you made with it is still here.'
  return (
    <Alert className="mb-4" variant={sub.status === 'on_hold' ? 'destructive' : 'default'}>
      <AlertTitle>Pro is off</AlertTitle>
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  )
}

function FeatureList({ items, className }: { items: ReadonlyArray<string>; className?: string }) {
  return (
    <ul className={cn('m-0 grid list-none gap-2.5 p-0', className)}>
      {items.map((item) => (
        <li key={item} className="flex gap-2 text-sm leading-snug">
          <Check className="mt-0.5 size-4 shrink-0 text-positive" strokeWidth={2.2} />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  )
}

function FreeCard({ status }: { status: Status }) {
  return (
    <Card className="flex flex-col gap-4">
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle>Free</CardTitle>
          {!status.pro && <Badge variant="secondary">Your plan</Badge>}
        </div>
        <CardDescription>Everything you need to split with friends, forever.</CardDescription>
      </CardHeader>
      <p className="m-0 text-2xl font-semibold tabular-nums">
        ₹0 <span className="text-sm font-normal text-muted-foreground">for ever</span>
      </p>
      <FeatureList items={FREE_FEATURES} />
      {!status.pro && (
        // The window's end depends on the clock, so this is browser-only.
        <ClientOnly>
          <FreeUsage status={status} />
        </ClientOnly>
      )}
    </Card>
  )
}

function FreeUsage({ status }: { status: Status }) {
  const now = Date.now()
  const meters = [
    { label: 'Assistant messages', used: status.usage.assistant, limit: status.limits.assistantPerMonth },
    { label: 'Receipt scans', used: status.usage.scans, limit: status.limits.scansPerMonth },
  ].map((m) => ({ ...m, count: m.used && m.used.resetsAt > now ? m.used.count : 0 }))
  return (
    <div className="mt-auto grid gap-3 rounded-lg bg-sunken p-3">
      <p className="m-0 text-xs font-medium text-muted-foreground">Your free AI this month</p>
      {meters.map((m) => (
        <div key={m.label} className="grid gap-1.5">
          <div className="flex justify-between text-xs">
            <span>{m.label}</span>
            <span className="tabular-nums text-muted-foreground">
              {m.count} of {m.limit}
            </span>
          </div>
          <Progress value={(m.count / m.limit) * 100} aria-label={`${m.label} used`} />
        </div>
      ))}
    </div>
  )
}

function ProCard({ status, initial }: { status: Status; initial: ProInterval }) {
  const [interval, setInterval] = useState<ProInterval>(initial)
  const checkout = useConvexAction(api.billing.checkout)
  const upgrade = useAction(
    async () => {
      window.location.href = await checkout({ interval, origin: window.location.origin })
    },
    { toastErrors: true },
  )
  const price = PRO_PRICES[interval]

  return (
    <Card className="flex flex-col gap-4 border-primary/40">
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-1.5">
            <Sparkles className="size-4 text-primary" />
            Pro
          </CardTitle>
          {status.pro ? <Badge>Your plan</Badge> : <Badge variant="positive">Save 33% yearly</Badge>}
        </div>
        <CardDescription>Everything in Free, plus:</CardDescription>
      </CardHeader>
      {!status.pro && (
        <div className="flex flex-wrap items-end justify-between gap-3">
          <p className="m-0 text-2xl font-semibold tabular-nums">
            {price.label}{' '}
            <span className="text-sm font-normal text-muted-foreground">
              a {price.per} · {price.note}
            </span>
          </p>
          <Tabs value={interval} onValueChange={(value: ProInterval) => setInterval(value)}>
            <TabsList aria-label="Billing period">
              <TabsTrigger value="month">Monthly</TabsTrigger>
              <TabsTrigger value="year">Yearly</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      )}
      <FeatureList items={PRO_FEATURES} />
      {!status.pro && (
        <div className="mt-auto grid gap-2">
          <Button
            size="lg"
            disabled={upgrade.pending || !status.available}
            onClick={() => void upgrade.run()}
          >
            {upgrade.pending ? <Spinner /> : <Sparkles />}
            Upgrade to Pro, {price.label} a {price.per}
          </Button>
          <p className="m-0 text-center text-xs text-muted-foreground">
            {status.available
              ? 'Secure checkout by Dodo Payments: UPI, cards and more. Cancel any time.'
              : 'Payments aren’t set up on this server yet.'}
          </p>
        </div>
      )}
    </Card>
  )
}
