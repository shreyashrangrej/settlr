'use client'

import Link from 'next/link'
import { convexQuery } from '@convex-dev/react-query'
import { useQuery } from '@tanstack/react-query'
import { HandPlatter, PartyPopper, Plane } from 'lucide-react'

import { ClientOnly } from '#/components/client-only'
import { buttonVariants } from '#/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '#/components/ui/card'
import type { Group } from '#/lib/types'
import { cn } from '#/lib/utils'
import { formatDate, formatMoney, plural } from '@settlr/shared/format'
import { tripDay } from '@settlr/shared/trip'
import { api } from '@settlr/backend/convex/_generated/api'

/** Today in the viewer's time zone, as `YYYY-MM-DD` (browser only). */
export function localToday() {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/**
 * Trip mode, on a group with a first and last day: which day of the trip
 * it is, each day's spending (against a daily budget, when the group has
 * a budget), and Trip Wrapped once it's over.
 */
export function TripCard({ group }: { group: Group }) {
  return (
    <ClientOnly>
      <TripCardBody group={group} />
    </ClientOnly>
  )
}

function TripCardBody({ group }: { group: Group }) {
  const { data } = useQuery(convexQuery(api.trips.daily, { groupId: group.id }))
  const today = localToday()
  const day = tripDay({ startDate: group.startDate!, endDate: group.endDate! }, today)
  const todayCents = data?.days.find((d) => d.date === today)?.cents ?? 0
  const max = Math.max(1, data?.dailyBudgetCents ?? 0, ...(data?.days.map((d) => d.cents) ?? []))
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Plane className="size-4 text-muted-foreground" />
          {day.phase === 'during'
            ? `Day ${day.day} of ${day.total}`
            : day.phase === 'before'
              ? `Starts in ${plural(day.daysToGo ?? 0, 'day')}`
              : 'Trip over'}
        </CardTitle>
        <CardDescription>
          {formatDate(group.startDate!)} – {formatDate(group.endDate!)}
          {data?.dailyBudgetCents
            ? ` · ${formatMoney(data.dailyBudgetCents, group.currency)} a day`
            : ''}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3 text-sm">
        {day.phase === 'during' && (
          <p className="m-0">
            <span className="font-medium tabular-nums">{formatMoney(todayCents, group.currency)}</span>{' '}
            <span className="text-muted-foreground">
              today
              {data?.dailyBudgetCents
                ? todayCents > data.dailyBudgetCents
                  ? `, ${formatMoney(todayCents - data.dailyBudgetCents, group.currency)} over`
                  : `, ${formatMoney(data.dailyBudgetCents - todayCents, group.currency)} left`
                : ''}
            </span>
          </p>
        )}
        {data && data.days.length <= 31 && (
          <div
            className="flex h-14 items-end gap-0.5"
            role="img"
            aria-label={`Spending per day: ${formatMoney(data.totalCents, group.currency)} in all`}
          >
            {data.days.map((d) => (
              <span
                key={d.date}
                title={`${formatDate(d.date)}: ${formatMoney(d.cents, group.currency)}`}
                className={cn(
                  'min-h-0.5 flex-1 rounded-sm',
                  data.dailyBudgetCents && d.cents > data.dailyBudgetCents
                    ? 'bg-warning'
                    : d.date === today
                      ? 'bg-primary'
                      : 'bg-chart-1/60',
                )}
                style={{ height: `${(d.cents / max) * 100}%` }}
              />
            ))}
          </div>
        )}
        <Link
          href={`/groups/${group.id}/wrapped`}
          className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'w-fit no-underline')}
        >
          <PartyPopper />
          {day.phase === 'after' ? 'See Trip Wrapped' : 'Wrapped so far'}
        </Link>
      </CardContent>
    </Card>
  )
}

/** Bills shared for the table to claim, until they're saved. */
export function OpenBills({ group }: { group: Group }) {
  const { data } = useQuery(convexQuery(api.bills.open, { groupId: group.id }))
  if (!data?.length) return null
  return (
    <Card>
      <CardHeader>
        <CardTitle>Bills being claimed</CardTitle>
        <CardDescription>Saved as expenses once every item is claimed.</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="m-0 grid list-none gap-2 p-0">
          {data.map((bill) => (
            <li key={bill.id}>
              <Link
                href={`/bill/${bill.token}`}
                className="flex items-center gap-2.5 rounded-lg bg-field px-3 py-2 text-sm no-underline"
              >
                <HandPlatter className="size-4 shrink-0 text-muted-foreground" />
                <span className="grid min-w-0 flex-1">
                  <span className="truncate font-medium">{bill.description}</span>
                  <span className="text-xs text-faint">
                    {bill.claimedCount} of {plural(bill.itemCount, 'item')} claimed
                  </span>
                </span>
                <span className="font-medium tabular-nums">
                  {formatMoney(bill.totalCents, group.currency)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}
