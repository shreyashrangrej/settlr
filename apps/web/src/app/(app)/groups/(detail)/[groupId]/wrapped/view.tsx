'use client'

import { convexQuery } from '@convex-dev/react-query'
import { useSuspenseQuery } from '@tanstack/react-query'
import {
  CalendarDays,
  Crown,
  Flame,
  PartyPopper,
  Repeat,
  Send,
  Trophy,
  Users,
  Wallet,
} from 'lucide-react'

import { categoryStyle, labelTint } from '#/components/category'
import { PersonAvatar } from '#/components/ledger'
import { buttonVariants } from '#/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '#/components/ui/card'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '#/components/ui/empty'
import { cn } from '#/lib/utils'
import { categoryLabel, formatDate, formatMoney, plural } from '@settlr/shared/format'
import { isCategory, type Category } from '@settlr/shared/schemas'
import { whatsappLink } from '@settlr/shared/share'
import { api } from '@settlr/backend/convex/_generated/api'

/**
 * Trip Wrapped: a look back at a trip (or any group) as a set of cards:
 * the total, per person and per day, the priciest day, the biggest
 * splurge, who covered the most, the top category and the thing bought
 * most often, then who paid what against their share.
 */
export function WrappedView({ groupId }: { groupId: string }) {
  const { data } = useSuspenseQuery(convexQuery(api.trips.wrapped, { groupId }))
  if (!data) return null
  if (data.expenseCount === 0) {
    return (
      <Empty className="border border-dashed">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <PartyPopper />
          </EmptyMedia>
          <EmptyTitle>Nothing to wrap yet</EmptyTitle>
          <EmptyDescription>Add a few expenses and the highlights show up here.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  const money = (cents: number) => formatMoney(cents, data.currency)
  const top = data.topCategory && isCategory(data.topCategory.category) ? data.topCategory : null
  const style = top ? categoryStyle({ category: top.category as Category, customCategory: null }) : null
  const summary = [
    `${data.name} Wrapped 🎉`,
    `${money(data.totalCents)} across ${plural(data.expenseCount, 'expense')}`,
    `${money(data.perPersonCents)} a person${data.dayCount > 1 ? `, ${money(data.perDayCents)} a day` : ''}`,
    data.biggest && `Biggest splurge: ${data.biggest.description} (${money(data.biggest.amountCents)})`,
    data.topPayer && `Covered the most: ${data.topPayer.name}`,
    data.favourite && `Bought most often: ${data.favourite.description} ×${data.favourite.count}`,
  ]
    .filter(Boolean)
    .join('\n')

  const facts = [
    data.priciestDay && {
      icon: <Flame />,
      label: 'Priciest day',
      value: formatDate(data.priciestDay.date),
      hint: money(data.priciestDay.cents),
    },
    data.biggest && {
      icon: <Trophy />,
      label: 'Biggest splurge',
      value: data.biggest.description,
      hint: `${money(data.biggest.amountCents)} on ${formatDate(data.biggest.date)}`,
    },
    data.topPayer && {
      icon: <Crown />,
      label: 'Covered the most',
      value: data.topPayer.name,
      hint: `Paid ${money(data.topPayer.paidCents)}`,
    },
    top &&
      style && {
        icon: <style.icon />,
        tint: labelTint(style.color),
        label: 'Top category',
        value: categoryLabel(top.category),
        hint: `${money(top.cents)} · ${Math.round((top.cents / Math.max(1, data.totalCents)) * 100)}%`,
      },
    data.favourite && {
      icon: <Repeat />,
      label: 'Bought most often',
      value: data.favourite.description,
      hint: `${data.favourite.count} times`,
    },
  ].filter((f): f is Exclude<typeof f, null | false | undefined | 0 | ''> => Boolean(f))

  return (
    <div className="grid gap-4">
      <Card className="overflow-hidden bg-primary-soft">
        <CardContent className="grid gap-3 py-2">
          <p className="m-0 flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <PartyPopper className="size-3.5" />
            {data.isTrip ? 'Trip Wrapped' : 'Wrapped'}
            {data.startDate && data.endDate && (
              <span>
                · {formatDate(data.startDate)} – {formatDate(data.endDate)}
              </span>
            )}
          </p>
          <h2 className="m-0 text-[2.25rem] leading-tight font-semibold tracking-[-0.03em] tabular-nums">
            {money(data.totalCents)}
          </h2>
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
            <span className="flex items-center gap-1.5">
              <Wallet className="size-3.5 text-muted-foreground" />
              {plural(data.expenseCount, 'expense')}
            </span>
            <span className="flex items-center gap-1.5">
              <Users className="size-3.5 text-muted-foreground" />
              {money(data.perPersonCents)} a person
            </span>
            {data.dayCount > 1 && (
              <span className="flex items-center gap-1.5">
                <CalendarDays className="size-3.5 text-muted-foreground" />
                {money(data.perDayCents)} a day over {plural(data.dayCount, 'day')}
              </span>
            )}
          </div>
          <a
            href={whatsappLink(summary)}
            target="_blank"
            rel="noreferrer"
            className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'w-fit no-underline')}
          >
            <Send />
            Share on WhatsApp
          </a>
        </CardContent>
      </Card>

      {facts.length > 0 && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-4">
          {facts.map((fact) => (
            <Card key={fact.label}>
              <CardContent className="grid gap-2">
                <span
                  className="grid size-8 place-items-center rounded-lg bg-tile text-muted-foreground [&_svg]:size-4"
                  style={'tint' in fact ? fact.tint : undefined}
                >
                  {fact.icon}
                </span>
                <span className="text-xs text-muted-foreground">{fact.label}</span>
                <span className="truncate text-base font-semibold">{fact.value}</span>
                <span className="text-xs text-faint tabular-nums">{fact.hint}</span>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Who paid what</CardTitle>
          <CardDescription>What each person paid, against their share.</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="m-0 grid list-none gap-2.5 p-0">
            {data.members.map((m) => (
              <li key={m.id} className="flex items-center gap-2.5 text-sm">
                <PersonAvatar name={m.name} size="sm" />
                <span className="min-w-0 flex-1 truncate">{m.name}</span>
                <span className="text-right tabular-nums">
                  <span className="block font-medium">Paid {money(m.paidCents)}</span>
                  <span className="block text-xs text-faint">Share {money(m.shareCents)}</span>
                </span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  )
}
