'use client'

import { convexQuery, useConvexMutation } from '@convex-dev/react-query'
import { useSuspenseQuery } from '@tanstack/react-query'
import Link from 'next/link'
import {
  CalendarClock,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Plus,
  Receipt,
  Trash2,
} from 'lucide-react'

import { AllExpenseRow } from '#/components/all-expense-row'
import { ConfirmAction } from '#/components/confirm-action'
import { EditCreditCard, billAmount, limitUse, type CreditCardValue } from '#/components/credit-cards'
import { ExpenseDialog } from '#/components/expense-dialog'
import { ExpenseSection, ExpenseTable } from '#/components/expense-list'
import { ExpensePage, PageIcon } from '#/components/expense-page'
import { useAction } from '#/components/ledger'
import { useAppRouter } from '#/components/navigation-progress'
import { cardLabel } from '#/components/payment-method'
import { PageHeader } from '#/components/page-header'
import { StatCard, StatGrid } from '#/components/stat-card'
import { Button, buttonVariants } from '#/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '#/components/ui/card'
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '#/components/ui/empty'
import { Progress } from '#/components/ui/progress'
import { useLocalToday } from '#/lib/local-today'
import { cn } from '#/lib/utils'
import { LAST_BILL, FIRST_BILL, ordinal } from '@settlr/shared/cards'
import { formatDate, formatMoney, plural } from '@settlr/shared/format'
import type { Id } from '@settlr/backend/convex/_generated/dataModel'
import { api } from '@settlr/backend/convex/_generated/api'

/**
 * One credit card and one of its bills: `offset` 0 is the next bill (what
 * you've put on the card since its last one), -1 the last one generated.
 */
export function CardView({
  cardId,
  today: serverToday,
  offset,
}: {
  cardId: string
  today: string
  offset: number
}) {
  const today = useLocalToday(serverToday)
  const { data } = useSuspenseQuery(
    convexQuery(api.creditCards.statement, { cardId, today, offset }),
  )
  // Removed while open (here or in another tab).
  if (!data) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>This card was removed</EmptyTitle>
          <EmptyDescription>
            <Link href="/cards">Back to credit cards</Link>
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  const { card } = data
  const generated = data.end < today
  const title = offset === 0 ? 'Next bill' : offset > 0 ? 'Later bill' : 'Bill'
  const limit = limitUse(data.totals, card)

  return (
    <>
      <PageHeader
        back={{ fallback: '/cards', label: 'Back to cards' }}
        media={
          <PageIcon>
            <CreditCard />
          </PageIcon>
        }
        title={cardLabel(card)}
        description={`Bill generated on the ${ordinal(card.statementDay)}, due on the ${ordinal(card.dueDay)}`}
        actions={
          <>
            <BillNav cardId={cardId} offset={offset} start={data.start} end={data.end} />
            <EditCreditCard card={card} />
            <ExpenseDialog
              target={{ kind: 'personal', creditCardId: card.id, currency: card.currency }}
              trigger={<Button />}
            >
              <Plus />
              Add expense
            </ExpenseDialog>
          </>
        }
      />

      <ExpensePage
        stats={
          <StatGrid>
            <StatCard
              label={offset === 0 ? 'Next bill so far' : generated ? 'Bill amount' : 'Bill so far'}
              icon={<Receipt />}
              value={billAmount(data.totals, card.currency)}
              hint={data.count > 0 && plural(data.count, 'expense')}
            />
            <StatCard
              label={generated ? 'Generated on' : 'Generates on'}
              icon={<CalendarDays />}
              value={formatDate(data.end)}
              hint={`For ${formatDate(data.start)} to ${formatDate(data.end)}`}
            />
            <StatCard label="Due on" icon={<CalendarClock />} value={formatDate(data.due)} />
            <StatCard
              label="Of the limit"
              icon={<CreditCard />}
              value={limit ? `${limit.percent}%` : ''}
              hint={
                limit ? `${formatMoney(card.limitCents ?? 0, card.currency)}${limit.note}` : 'No limit set'
              }
            />
          </StatGrid>
        }
        aside={
          <div className="grid gap-4">
            {limit && <Limit card={card} limit={limit} />}
            <RemoveCard card={card} />
          </div>
        }
      >
        <ExpenseSection
          title={`${title}: ${formatDate(data.start)} – ${formatDate(data.end)}`}
          empty={
            data.items.length === 0 && {
              icon: <CreditCard />,
              title: 'Nothing on this bill',
              description:
                offset === 0
                  ? `Expenses you pay with ${card.name} until ${formatDate(data.end)} add up here. Pick the card under “Paid with” when you add one.`
                  : `You didn’t put anything on ${card.name} from ${formatDate(data.start)} to ${formatDate(data.end)}.`,
            }
          }
          note={data.truncated && 'This bill has a lot of expenses; only the latest are shown and added up.'}
        >
          <ExpenseTable columns={['Where', 'Paid by']}>
            {data.items.map((item) => (
              <AllExpenseRow key={item.key} item={item} />
            ))}
          </ExpenseTable>
        </ExpenseSection>
      </ExpensePage>
    </>
  )
}

/** Previous and next bill links, like the month switcher. */
function BillNav({
  cardId,
  offset,
  start,
  end,
}: {
  cardId: string
  offset: number
  start: string
  end: string
}) {
  const link = (to: number, label: string, icon: React.ReactNode) =>
    to < FIRST_BILL || to > LAST_BILL ? (
      <Button variant="ghost" size="icon-xs" aria-label={label} disabled>
        {icon}
      </Button>
    ) : (
      <Link
        href={to === 0 ? `/cards/${cardId}` : `/cards/${cardId}?bill=${to}`}
        aria-label={label}
        title={label}
        className={buttonVariants({ variant: 'ghost', size: 'icon-xs' })}
      >
        {icon}
      </Link>
    )
  return (
    <nav
      className="flex h-8.5 items-center gap-0.5 rounded-lg border border-input bg-card px-0.5 sm:h-7.5"
      aria-label="Bill"
    >
      {link(offset - 1, 'Previous bill', <ChevronLeft />)}
      <span className="min-w-28 px-1 text-center text-ui font-medium tabular-nums" title={`${formatDate(start)} – ${formatDate(end)}`}>
        {offset === 0 ? 'Next bill' : offset === -1 ? 'Last bill' : `Bill of ${formatDate(end)}`}
      </span>
      {link(offset + 1, 'Next bill', <ChevronRight />)}
    </nav>
  )
}

function Limit({
  card,
  limit: { used, left, percent, note },
}: {
  card: CreditCardValue
  limit: NonNullable<ReturnType<typeof limitUse>>
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Credit limit</CardTitle>
        <CardDescription>This bill against the card’s limit{note}.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-2 text-sm">
        <Progress
          value={Math.min(100, percent)}
          aria-label="Of the credit limit"
          className={cn(left < 0 && '[&_[data-slot=progress-indicator]]:bg-destructive')}
        />
        <div className="flex justify-between gap-2 tabular-nums">
          <span>{formatMoney(used, card.currency)} used</span>
          <span className={left < 0 ? 'text-destructive' : 'text-muted-foreground'}>
            {left >= 0
              ? `${formatMoney(left, card.currency)} left`
              : `${formatMoney(-left, card.currency)} over`}
          </span>
        </div>
      </CardContent>
    </Card>
  )
}

function RemoveCard({ card }: { card: CreditCardValue }) {
  const remove = useConvexMutation(api.creditCards.remove)
  const router = useAppRouter()
  const { run } = useAction(remove, { success: `${card.name} removed`, toastErrors: true })
  return (
    <ConfirmAction
      title={`Remove ${card.name}?`}
      description="Its expenses stay, still marked as paid by credit card; they just aren’t on this card any more."
      confirmLabel="Remove"
      onConfirm={async () => {
        if (!(await run({ cardId: card.id as Id<'creditCards'> }))) return false
        router.push('/cards')
        return true
      }}
      trigger={
        <Button
          variant="ghost"
          size="sm"
          className="justify-self-start text-muted-foreground hover:text-destructive"
        >
          <Trash2 />
          Remove card
        </Button>
      }
    />
  )
}
