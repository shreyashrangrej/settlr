'use client'

import { useState, type ReactNode } from 'react'
import { convexQuery, useConvexAction } from '@convex-dev/react-query'
import { useSuspenseQuery } from '@tanstack/react-query'
import type { FunctionReturnType } from 'convex/server'
import { Check, CreditCard, Sparkles } from 'lucide-react'

import { ClientOnly } from '#/components/client-only'
import { PageIcon } from '#/components/expense-page'
import { useAction } from '#/components/ledger'
import { PageHeader } from '#/components/page-header'
import { Alert, AlertDescription, AlertTitle } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { Progress } from '#/components/ui/progress'
import { Spinner } from '#/components/ui/spinner'
import { Tabs, TabsList, TabsTrigger } from '#/components/ui/tabs'
import { FREE_FEATURES, PRO_FEATURES, PRO_PRICES, YEARLY_SAVING, type ProInterval } from '#/lib/pro'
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

      <div className="mt-7 grid gap-x-4 gap-y-7 md:grid-cols-2">
        <FreeCard status={status} />
        <ProCard status={status} initial={interval} />
      </div>
      <p className="mt-4 mb-0 text-center text-xs text-muted-foreground">
        {status.available
          ? 'Prices in Indian rupees, tax included. Secure checkout by Dodo Payments: UPI, cards and more. Cancel any time.'
          : 'Payments aren’t set up on this server yet.'}
      </p>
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

function FeatureList({ items }: { items: ReadonlyArray<string> }) {
  return (
    <ul className="m-0 grid list-none gap-2.5 border-t p-0 pt-5">
      {items.map((item) => (
        <li key={item} className="flex gap-2 text-sm leading-snug">
          <Check className="mt-0.5 size-4 shrink-0 text-positive" strokeWidth={2.2} />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  )
}

/**
 * A plan, in the landing page's shape: name, the price, one action, then
 * what's in it. `tag` sits on the top edge; `featured` rings the card.
 */
function PlanCard({
  id,
  title,
  blurb,
  tag,
  featured,
  price,
  per,
  note,
  aside,
  action,
  children,
}: {
  id: string
  title: ReactNode
  blurb: string
  tag?: { label: string; primary: boolean }
  featured?: boolean
  price: string
  per: string
  note: string
  aside?: ReactNode
  action: ReactNode
  children: ReactNode
}) {
  return (
    <section
      aria-labelledby={id}
      className={cn(
        'relative flex flex-col gap-5 rounded-xl border bg-card p-5 sm:p-6',
        featured && 'border-primary shadow-[0_0_0_1px_var(--accent)]',
      )}
    >
      {tag && (
        <span
          className={cn(
            'absolute -top-3 left-5 inline-flex h-6 items-center rounded-full px-2.5 text-xs font-medium sm:left-6',
            tag.primary ? 'bg-primary text-primary-foreground' : 'border bg-muted text-foreground',
          )}
        >
          {tag.label}
        </span>
      )}
      <div className="grid gap-1">
        <h2 id={id} className="m-0 flex items-center gap-1.5 text-base font-semibold">
          {title}
        </h2>
        <p className="m-0 text-sm text-muted-foreground">{blurb}</p>
      </div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-1.5">
          <p className="m-0 flex items-baseline gap-x-2">
            <span className="text-[2.5rem] leading-none font-semibold tracking-[-0.04em] tabular-nums">
              {price}
            </span>
            <span className="text-sm text-muted-foreground">{per}</span>
          </p>
          <p className="m-0 text-xs text-muted-foreground">{note}</p>
        </div>
        {aside}
      </div>
      {action}
      {children}
    </section>
  )
}

function FreeCard({ status }: { status: Status }) {
  return (
    <PlanCard
      id="plan-free"
      title="Free"
      blurb="Everything you need to split with friends, forever."
      tag={status.pro ? undefined : { label: 'Your plan', primary: false }}
      price="₹0"
      per="for ever"
      note="No card needed"
      action={
        <Button size="lg" variant="outline" disabled className="w-full">
          {status.pro ? 'Included in Pro' : 'Your current plan'}
        </Button>
      }
    >
      <FeatureList items={FREE_FEATURES} />
      {!status.pro && (
        // The window's end depends on the clock, so this is browser-only.
        <ClientOnly>
          <FreeUsage status={status} />
        </ClientOnly>
      )}
    </PlanCard>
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
  const sub = status.subscription
  const [interval, setInterval] = useState<ProInterval>(
    status.pro && sub && !sub.complimentary ? (sub.interval === 'year' ? 'year' : 'month') : initial,
  )
  const checkout = useConvexAction(api.billing.checkout)
  const upgrade = useAction(
    async () => {
      window.location.href = await checkout({ interval, origin: window.location.origin })
    },
    { toastErrors: true },
  )
  const portal = useConvexAction(api.billing.portal)
  const manage = useAction(
    async () => {
      window.location.href = await portal({ origin: window.location.origin })
    },
    { toastErrors: true },
  )
  const price = PRO_PRICES[interval]

  let action: ReactNode
  if (!status.pro) {
    action = (
      <Button
        size="lg"
        className="w-full"
        disabled={upgrade.pending || !status.available}
        onClick={() => void upgrade.run()}
      >
        {upgrade.pending ? <Spinner /> : <Sparkles />}
        Upgrade to Pro, {price.label} a {price.per}
      </Button>
    )
  } else if (status.canManage) {
    action = (
      <Button
        size="lg"
        variant="outline"
        className="w-full"
        disabled={manage.pending}
        onClick={() => void manage.run()}
      >
        {manage.pending ? <Spinner /> : <CreditCard />}
        Manage billing
      </Button>
    )
  } else {
    action = (
      <Button size="lg" variant="outline" disabled className="w-full">
        Your current plan
      </Button>
    )
  }

  return (
    <PlanCard
      id="plan-pro"
      title={
        <>
          <Sparkles className="size-4 text-primary" />
          Pro
        </>
      }
      blurb="Everything in Free, plus:"
      tag={
        status.pro
          ? { label: 'Your plan', primary: true }
          : { label: `Save ${YEARLY_SAVING.percent} yearly`, primary: true }
      }
      featured
      price={price.label}
      per={`a ${price.per}`}
      note={price.note}
      aside={
        <Tabs value={interval} onValueChange={(value: ProInterval) => setInterval(value)}>
          <TabsList aria-label="Billing period">
            <TabsTrigger value="month">Monthly</TabsTrigger>
            <TabsTrigger value="year">Yearly</TabsTrigger>
          </TabsList>
        </Tabs>
      }
      action={action}
    >
      <FeatureList items={PRO_FEATURES} />
    </PlanCard>
  )
}
