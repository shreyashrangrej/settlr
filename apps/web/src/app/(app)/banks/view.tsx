'use client'

import { convexQuery } from '@convex-dev/react-query'
import { useSuspenseQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { ChevronRight, Landmark, Wallet } from 'lucide-react'

import { AddBank, BankBalance } from '#/components/bank-accounts'
import { PageIcon } from '#/components/expense-page'
import { PageHeader, SplitLayout } from '#/components/page-header'
import { accountLabel } from '#/components/payment-method'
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
import { formatMoney } from '@settlr/shared/format'
import type { Currency } from '@settlr/shared/schemas'
import type { FunctionReturnType } from 'convex/server'
import { api } from '@settlr/backend/convex/_generated/api'

type Bank = FunctionReturnType<typeof api.banks.mine>[number]

/** Bank accounts: each with what's left in it after what you paid by UPI. */
export function BanksView() {
  const { data: banks } = useSuspenseQuery(convexQuery(api.banks.mine, {}))
  const totals = new Map<Currency, number>()
  for (const b of banks) totals.set(b.currency, (totals.get(b.currency) ?? 0) + b.balanceCents)

  return (
    <>
      <PageHeader
        media={
          <PageIcon>
            <Landmark />
          </PageIcon>
        }
        title="Bank accounts"
        description="What’s in each account, after what you’ve paid by UPI."
        actions={<AddBank />}
      />

      <SplitLayout aside={<About />}>
        {banks.length === 0 ? (
          <Empty className="border border-dashed">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Landmark />
              </EmptyMedia>
              <EmptyTitle>No bank accounts yet</EmptyTitle>
              <EmptyDescription>
                Add a bank with its balance. Then pick it under “Paid with” when you pay by UPI, and
                the amount comes off it.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <AddBank variant="outline" />
            </EmptyContent>
          </Empty>
        ) : (
          <>
            <StatGrid>
              <StatCard
                label="Total balance"
                icon={<Wallet />}
                value={[...totals].map(([currency, cents]) => formatMoney(cents, currency)).join(' + ')}
              />
              <StatCard label="Accounts" icon={<Landmark />} value={banks.length} />
            </StatGrid>
            <ul
              aria-label="Your bank accounts"
              className="stagger grid grid-cols-[repeat(auto-fill,minmax(18rem,1fr))] gap-4"
            >
              {banks.map((bank) => (
                <li key={bank.id}>
                  <BankTile bank={bank} />
                </li>
              ))}
            </ul>
          </>
        )}
      </SplitLayout>
    </>
  )
}

function BankTile({ bank }: { bank: Bank }) {
  return (
    <Link
      href={`/banks/${bank.id}`}
      aria-label={`${accountLabel(bank)}, balance ${formatMoney(bank.balanceCents, bank.currency)}`}
      className="block h-full rounded-xl no-underline outline-none transition-[translate] duration-200 ease-out-quint hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
    >
      <Card size="sm" className="h-full transition-[border-color] duration-200 hover:border-primary/50">
        <CardHeader>
          <div className="flex min-w-0 items-center gap-3">
            <PageIcon>
              <Landmark />
            </PageIcon>
            <div className="flex min-w-0 flex-col gap-0.5">
              <CardTitle className="truncate">{bank.name}</CardTitle>
              <CardDescription className="tabular-nums">
                {bank.last4 ? `··${bank.last4} · ` : ''}
                {bank.currency}
              </CardDescription>
            </div>
          </div>
          <CardAction>
            <ChevronRight className="size-4 text-muted-foreground" />
          </CardAction>
        </CardHeader>
        <CardContent className="mt-auto grid gap-0.5 text-sm">
          <span className="text-xs text-muted-foreground">
            {bank.balanceCents < 0 ? 'Balance (overdrawn)' : 'Balance'}
          </span>
          <BankBalance
            cents={bank.balanceCents}
            currency={bank.currency}
            className="text-lg font-semibold"
          />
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
          <Landmark className="size-4 text-primary" aria-hidden="true" />
          How bank accounts work
        </CardTitle>
        <CardDescription>
          When you add an expense or settle up by UPI, pick the bank under{' '}
          <span className="font-medium text-foreground">Paid with</span>. The whole amount comes off
          its balance, even when it’s split, since that’s what left the account. Change or delete the
          expense and the balance follows. Settlr isn’t connected to your bank, so set the balance
          yourself when money comes in. Only you see your accounts.
        </CardDescription>
      </CardHeader>
    </Card>
  )
}
