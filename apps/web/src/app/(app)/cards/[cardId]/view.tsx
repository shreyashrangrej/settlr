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
import { EditCreditCard, billAmount, type CreditCardValue } from '#/components/credit-cards'
import { ExpenseDialog } from '#/components/expense-dialog'
import { ExpenseSection, ExpenseTable } from '#/components/expense-list'
import { ExpensePage, PageIcon } from '#/components/expense-page'
import { useAction } from '#/components/ledger'
import { useAppRouter } from '#/components/navigation-progress'
import { PageHeader } from '#/components/page-header'
import { StatCard, StatGrid } from '#/components/stat-card'
import { Button, buttonVariants } from '#/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '#/components/ui/card'
import { Progress } from '#/components/ui/progress'
import { ordinal } from '@settlr/shared/cards'
import { formatDate, formatMoney, plural } from '@settlr/shared/format'
import type { Id } from '@settlr/backend/convex/_generated/dataModel'
import { api } from '@settlr/backend/convex/_generated/api'

/**
 * One credit card and one of its bills: `offset` 0 is the next bill (what
 * you've put on the card since its last one), -1 the last one generated.
 */
export function CardView({
  cardId,
  today,
  offset,
}: {
  cardId: string
  today: string
  offset: number
}) {
  const { data } = useSuspenseQuery(
    convexQuery(api.creditCards.statement, { cardId, today, offset }),
  )
  // Removed (in another tab): the page goes back to the list.
  if (!data) return null
  const { card } = data
  const generated = data.end < today
  const title = offset === 0 ? 'Next bill' : offset > 0 ? 'Later bill' : 'Bill'
  const main = data.totals.find((t) => t.currency === card.currency)?.cents ?? 0

  return (
    <>
      <PageHeader
        back={{ fallback: '/cards', label: 'Back to cards' }}
        media={
          <PageIcon>
            <CreditCard />
          </PageIcon>
        }
        title={card.last4 ? `${card.name} ··${card.last4}` : card.name}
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
              value={card.limitCents ? `${Math.round((main / card.limitCents) * 100)}%` : ''}
              hint={card.limitCents ? formatMoney(card.limitCents, card.currency) : 'No limit set'}
            />
          </StatGrid>
        }
        aside={
          <div className="grid gap-4">
            {card.limitCents !== null && <Limit card={card} cents={main} />}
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
          note={data.truncated && 'This bill has a lot of expenses; only the first ones are shown.'}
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
  const link = (to: number, label: string, icon: React.ReactNode) => (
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

function Limit({ card, cents }: { card: CreditCardValue; cents: number }) {
  const limit = card.limitCents ?? 1
  const left = limit - cents
  return (
    <Card>
      <CardHeader>
        <CardTitle>Credit limit</CardTitle>
        <CardDescription>This bill against the card’s limit.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-2 text-sm">
        <Progress value={Math.min(100, (cents / limit) * 100)} aria-label="Of the credit limit" />
        <div className="flex justify-between gap-2 tabular-nums">
          <span>{formatMoney(cents, card.currency)} used</span>
          <span className="text-muted-foreground">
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
