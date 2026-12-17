'use client'

import { convexQuery } from '@convex-dev/react-query'
import { useSuspenseQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { CalendarClock, ChevronRight, CreditCard, History, Receipt } from 'lucide-react'

import { AddCreditCard, billAmount, limitUse } from '#/components/credit-cards'
import { PageIcon } from '#/components/expense-page'
import { cardLabel } from '#/components/payment-method'
import { PageHeader, SplitLayout } from '#/components/page-header'
import { StatCard, StatGrid } from '#/components/stat-card'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '#/components/ui/card'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '#/components/ui/empty'
import { Progress } from '#/components/ui/progress'
import { useLocalToday } from '#/lib/local-today'
import { cn } from '#/lib/utils'
import { formatDate, formatMoney } from '@settlr/shared/format'
import type { Currency } from '@settlr/shared/schemas'
import type { FunctionReturnType } from 'convex/server'
import { api } from '@settlr/backend/convex/_generated/api'

type CardRow = FunctionReturnType<typeof api.creditCards.overview>[number]
type Totals = Array<{ currency: Currency; cents: number }>

function sum(all: Array<Totals>): Totals {
  const sums = new Map<Currency, number>()
  for (const t of all.flat()) sums.set(t.currency, (sums.get(t.currency) ?? 0) + t.cents)
  return [...sums].map(([currency, cents]) => ({ currency, cents })).sort((a, b) => b.cents - a.cents)
}

/**
 * Credit cards: each card with what's on its next bill so far (the
 * expenses you paid with it since its last statement) and its last bill.
 */
export function CardsView({ today: serverToday }: { today: string }) {
  const today = useLocalToday(serverToday)
  const { data: cards } = useSuspenseQuery(convexQuery(api.creditCards.overview, { today }))
  const next = sum(cards.map((c) => c.next.totals))
  const last = sum(cards.filter((c) => c.last.due >= today).map((c) => c.last.totals))
  const soonest = [...cards].sort((a, b) => a.next.end.localeCompare(b.next.end))[0]
  const money = (totals: Totals) => totals.map((t) => formatMoney(t.cents, t.currency)).join(' + ')

  return (
    <>
      <PageHeader
        media={
          <PageIcon>
            <CreditCard />
          </PageIcon>
        }
        title="Credit cards"
        description="What you’ve put on each card, and what its next bill will be."
        actions={<AddCreditCard />}
      />

      <SplitLayout aside={<About />}>
        <StatGrid>
          <StatCard label="Next bills so far" icon={<Receipt />} value={money(next)} />
          <StatCard
            label="Last bills still due"
            icon={<History />}
            value={money(last.filter((t) => t.cents > 0))}
          />
          <StatCard
            label="Next bill generated"
            icon={<CalendarClock />}
            value={soonest ? formatDate(soonest.next.end) : ''}
            hint={soonest?.name}
          />
          <StatCard label="Cards" icon={<CreditCard />} value={cards.length || ''} />
        </StatGrid>

        {cards.length === 0 ? (
          <Empty className="border border-dashed">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <CreditCard />
              </EmptyMedia>
              <EmptyTitle>No credit cards yet</EmptyTitle>
              <EmptyDescription>
                Add a card with the day its bill is generated. Then pick it under “Paid with” when
                you add an expense, and see what its next bill will be.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <AddCreditCard variant="outline" />
            </EmptyContent>
          </Empty>
        ) : (
          <ul aria-label="Your cards" className="stagger grid grid-cols-[repeat(auto-fill,minmax(18rem,1fr))] gap-4">
            {cards.map((card) => (
              <li key={card.id}>
                <CardTile card={card} today={today} />
              </li>
            ))}
          </ul>
        )}
      </SplitLayout>
    </>
  )
}

function CardTile({ card, today }: { card: CardRow; today: string }) {
  const limit = limitUse(card.next.totals, card)
  const lastDue = card.last.due >= today && card.last.count > 0
  return (
    <Link
      href={`/cards/${card.id}`}
      aria-label={`${cardLabel(card)}, next bill so far ${billAmount(card.next.totals, card.currency)}${lastDue ? `, last bill ${billAmount(card.last.totals, card.currency)} due ${formatDate(card.last.due)}` : ''}`}
      className="block h-full rounded-xl no-underline outline-none transition-[translate] duration-200 ease-out-quint hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
    >
      <Card size="sm" className="h-full transition-[border-color] duration-200 hover:border-primary/50">
        <CardHeader>
          <div className="flex min-w-0 items-center gap-3">
            <PageIcon>
              <CreditCard />
            </PageIcon>
            <div className="flex min-w-0 flex-col gap-0.5">
              <CardTitle className="truncate">{card.name}</CardTitle>
              <CardDescription className="tabular-nums">
                {card.last4 ? `··${card.last4} · ` : ''}Bill on {formatDate(card.next.end)}
              </CardDescription>
            </div>
          </div>
          <CardAction>
            <ChevronRight className="size-4 text-muted-foreground" />
          </CardAction>
        </CardHeader>
        <CardContent className="mt-auto grid gap-2.5 text-sm">
          <div className="grid gap-0.5">
            <span className="text-xs text-muted-foreground">Next bill so far</span>
            <span className="text-lg font-semibold tabular-nums" data-testid="next-bill">
              {billAmount(card.next.totals, card.currency)}
            </span>
          </div>
          {limit && card.limitCents !== null && (
            <div className="grid gap-1">
              <Progress
                value={Math.min(100, limit.percent)}
                aria-label="Of the credit limit"
                className={cn(limit.left < 0 && '[&_[data-slot=progress-indicator]]:bg-destructive')}
              />
              <span
                className={cn(
                  'text-xs tabular-nums',
                  limit.left < 0 ? 'text-destructive' : 'text-muted-foreground',
                )}
              >
                {limit.percent}% of {formatMoney(card.limitCents, card.currency)} limit
                {limit.note}
              </span>
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            {lastDue ? (
              <>
                Last bill{' '}
                <span className="font-medium text-foreground tabular-nums">
                  {billAmount(card.last.totals, card.currency)}
                </span>
                , due {formatDate(card.last.due)}
              </>
            ) : (
              <>Due {formatDate(card.next.due)}, after this bill is generated</>
            )}
          </p>
          {card.truncated && (
            <p className="text-xs text-muted-foreground">
              There’s more on this card than is added up here.
            </p>
          )}
        </CardContent>
      </Card>
    </Link>
  )
}

function About() {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CreditCard className="size-4 text-primary" aria-hidden="true" />
          How cards work
        </CardTitle>
        <CardDescription>
          When you add an expense, pick a card under{' '}
          <span className="font-medium text-foreground">Paid with</span>. It counts toward the
          card’s next bill: everything you paid with it since the last bill was generated, up to
          and including the day the next one is. The whole amount counts, even when it’s split,
          since that’s what the card was charged. Only you see your cards.
        </CardDescription>
      </CardHeader>
    </Card>
  )
}
