'use client'

import { CategoryBudgets } from '#/components/category-budgets'
import { convexQuery } from '@convex-dev/react-query'
import { useSuspenseQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { CircleCheck, PiggyBank, User, Users, UsersRound, Wallet } from 'lucide-react'

import { BudgetCard, type Spending } from '#/components/budget'
import { IconTile } from '#/components/category'
import { type Balance, BalanceAvatar, toBalances } from '#/components/ledger'
import { MonthNav } from '#/components/month-nav'
import { PageHeader, SplitLayout } from '#/components/page-header'
import { StatCard, StatGrid } from '#/components/stat-card'
import { buttonVariants } from '#/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '#/components/ui/card'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '#/components/ui/empty'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table'
import { formatMoney, formatMonth } from '@settlr/shared/format'
import { cn } from '#/lib/utils'
import { api } from '@settlr/backend/convex/_generated/api'

const SOURCES = [
  { key: 'personal', label: 'Personal', icon: <User />, to: '/personal' },
  { key: 'friends', label: 'With friends', icon: <UsersRound />, to: '/friends' },
  { key: 'groups', label: 'In groups', icon: <Users />, to: '/groups' },
] as const

/**
 * The monthly budget for `month`. `thisMonth` and `today` come from the
 * server, so the server and client render the same days.
 */
export function BudgetView({
  month,
  thisMonth,
  today,
}: {
  month: string
  thisMonth: string
  today: string
}) {
  const { data: budgets } = useSuspenseQuery(convexQuery(api.budgets.list, {}))
  const { data: spending } = useSuspenseQuery(
    convexQuery(api.budgets.monthSpending, { month }),
  )
  const { data: friends } = useSuspenseQuery(convexQuery(api.friends.list, {}))
  const { data: groups } = useSuspenseQuery(convexQuery(api.groups.list, {}))
  // What you still owe right now, from any month: your share of those
  // expenses already counts above, in the month each one happened.
  const owing = toBalances(friends, groups).filter((b) => b.cents < 0)
  const sum = (pick: (s: Spending) => number) =>
    spending
      .filter((s) => pick(s) > 0)
      .map((s) => formatMoney(pick(s), s.currency))
      .join(' + ')

  return (
    <>
      <PageHeader
        title="Monthly budget"
        description="Everything you spend: personal expenses plus your share with friends and in groups."
        actions={<MonthNav to="/budget" month={month} thisMonth={thisMonth} />}
      />

      <SplitLayout
        aside={
          <>
            <BudgetCard
              month={month}
              today={today}
              budgets={budgets}
              spending={spending}
              defaultCurrency={spending[0]?.currency}
            />
            <CategoryBudgets budgets={budgets} spending={spending} />
          </>
        }
      >
        <StatGrid>
          <StatCard label={`Spent in ${formatMonth(month)}`} icon={<Wallet />} value={sum((s) => s.total)} />
          {SOURCES.map((source) => {
            const unsettled = oweTotal(owing.filter((b) => `${b.kind}s` === source.key))
            return (
              <StatCard
                key={source.key}
                label={source.label}
                icon={source.icon}
                value={sum((s) => s[source.key])}
                hint={unsettled && `${unsettled} not settled`}
              />
            )
          })}
        </StatGrid>

        <Card className="gap-0 pb-0">
          <CardHeader className="pb-2.5">
            <CardTitle>Where it went</CardTitle>
            <CardDescription>
              Your share of each expense; settle-up payments don’t count.
            </CardDescription>
          </CardHeader>
          {/* The table runs edge to edge (see ui/table.tsx). */}
          <CardContent className="px-0">
            {spending.length === 0 ? (
              <Empty className="py-10">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <PiggyBank />
                  </EmptyMedia>
                  <EmptyTitle>Nothing spent in {formatMonth(month)}</EmptyTitle>
                  <EmptyDescription>
                    Expenses you log or share show up here.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              // Laid out like a group's expenses: an icon tile and the name,
              // with the currency and share as the line under it.
              <Table className="table-fixed">
                <TableHeader>
                  <TableRow>
                    <TableHead>Source</TableHead>
                    <TableHead className="hidden w-48 md:table-cell">Share of spending</TableHead>
                    <TableHead className="w-32 text-right">Spent</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {spending.flatMap((row) =>
                    SOURCES.filter((source) => row[source.key] > 0).map((source) => {
                      const share = Math.round((row[source.key] / row.total) * 100)
                      return (
                        <TableRow key={`${row.currency}:${source.key}`}>
                          <TableCell className="font-medium">
                            <span className="flex items-center gap-2.5">
                              <IconTile className="text-primary">{source.icon}</IconTile>
                              <span className="grid min-w-0">
                                <Link
                                  href={source.to}
                                  className="truncate text-foreground no-underline hover:text-primary"
                                >
                                  {source.label}
                                </Link>
                                <span className="truncate text-xs font-normal text-faint">
                                  {row.currency}
                                  <span className="md:hidden"> · {share}% of spending</span>
                                </span>
                              </span>
                            </span>
                          </TableCell>
                          <TableCell className="hidden md:table-cell">
                            <span className="flex items-center gap-2.5">
                              <span className="h-1 flex-1 overflow-hidden rounded-full bg-track">
                                <span
                                  className="block h-full origin-left animate-grow-x rounded-full bg-primary"
                                  style={{ width: `${share}%` }}
                                />
                              </span>
                              <span className="w-9 text-right text-xs text-muted-foreground tabular-nums">
                                {share}%
                              </span>
                            </span>
                          </TableCell>
                          <TableCell className="text-right font-medium tabular-nums">
                            {formatMoney(row[source.key], row.currency)}
                          </TableCell>
                        </TableRow>
                      )
                    }),
                  )}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        <NotSettled owing={owing} />
      </SplitLayout>
    </>
  )
}

/** "₹1,200.00 + $40.00": what `rows` add up to that you owe, per currency. */
function oweTotal(rows: Array<Balance>) {
  const totals = new Map<string, number>()
  for (const b of rows) totals.set(b.currency, (totals.get(b.currency) ?? 0) - b.cents)
  return [...totals]
    .map(([currency, cents]) => formatMoney(cents, currency as Balance['currency']))
    .join(' + ')
}

/**
 * Who you still owe, from any month, each with a Settle button. Your share
 * of those expenses already counts as spending in the month of the expense,
 * and paying it back doesn't count again, so this is money still to leave
 * your pocket for spending you've already done.
 */
function NotSettled({ owing }: { owing: Array<Balance> }) {
  return (
    <Card role="region" className="gap-0 pb-0" aria-labelledby="not-settled-h">
      <CardHeader className="pb-2.5">
        <CardTitle id="not-settled-h">Not settled yet</CardTitle>
        <CardDescription>
          {owing.length > 0
            ? `You owe ${oweTotal(owing)} in all, from any month. It already counts as spending in the month of each expense; paying it back won’t count again.`
            : 'What you still owe friends and groups, from any month.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="px-0">
        {owing.length === 0 ? (
          <Empty className="py-8">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <CircleCheck />
              </EmptyMedia>
              <EmptyTitle>Nothing to settle</EmptyTitle>
              <EmptyDescription>You don’t owe anyone.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <Table className="table-fixed">
            <TableHeader>
              <TableRow>
                <TableHead>Who</TableHead>
                <TableHead className="w-32 text-right">You owe</TableHead>
                <TableHead className="w-20">
                  <span className="sr-only">Settle</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {owing.map((b) => {
                const amount = formatMoney(-b.cents, b.currency)
                return (
                  <TableRow key={b.key}>
                    <TableCell className="font-medium">
                      <span className="flex items-center gap-2.5">
                        <BalanceAvatar balance={b} />
                        <span className="grid min-w-0">
                          <Link
                            href={b.href}
                            className="truncate text-foreground no-underline hover:text-primary"
                          >
                            {b.name}
                          </Link>
                          <span className="truncate text-xs font-normal text-faint">{b.sub}</span>
                        </span>
                      </span>
                    </TableCell>
                    <TableCell className="text-right font-medium text-destructive tabular-nums">
                      {amount}
                    </TableCell>
                    <TableCell className="text-right">
                      <Link
                        href={b.settleHref}
                        aria-label={`Settle ${amount} with ${b.name}`}
                        className={cn(buttonVariants({ variant: 'contrast', size: 'sm' }), 'no-underline')}
                      >
                        Settle
                      </Link>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  )
}
