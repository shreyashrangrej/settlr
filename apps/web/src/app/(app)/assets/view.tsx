'use client'

import { startTransition, useState } from 'react'
import { convexQuery } from '@convex-dev/react-query'
import { useSuspenseQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { CalendarClock, Landmark, PiggyBank, TrendingUp, Vault } from 'lucide-react'

import { AddAsset, AssetIcon, UpdateValues, assetStyle, type Asset } from '#/components/assets'
import { IconTile } from '#/components/category'
import { ExpenseRow, ExpenseSection, ExpenseTable } from '#/components/expense-list'
import { ExpensePage, PageIcon } from '#/components/expense-page'
import { SignedAmount } from '#/components/ledger'
import { accountLabel } from '#/components/payment-method'
import { PageHeader } from '#/components/page-header'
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
import { Progress, ProgressLabel, ProgressValue } from '#/components/ui/progress'
import { Tabs, TabsList, TabsTrigger } from '#/components/ui/tabs'
import { ValueChart } from '#/components/value-chart'
import { useLocalToday } from '#/lib/local-today'
import {
  daysBetween,
  formatPercent,
  gainOf,
  KIND_INFO,
  mainCurrency,
  STALE_DAYS,
} from '@settlr/shared/assets'
import { formatDate, formatMoney, plural } from '@settlr/shared/format'
import type { Currency } from '@settlr/shared/schemas'
import type { FunctionReturnType } from 'convex/server'
import { api } from '@settlr/backend/convex/_generated/api'

type Bank = FunctionReturnType<typeof api.assets.overview>['banks'][number]

// How long before a deposit matures the page says so.
const SOON_DAYS = 60

/** Everything you own: what it comes to, how that's changed, and where it is. */
export function AssetsView({ today: serverToday }: { today: string }) {
  const today = useLocalToday(serverToday)
  const { data } = useSuspenseQuery(convexQuery(api.assets.overview, { today }))
  const all = [...data.assets, ...data.banks]
  const main = mainCurrency(all)
  const [picked, setPicked] = useState<Currency | null>(null)
  const currencies = [...new Set(all.map((a) => a.currency))].sort(
    (a, b) => Number(b === main) - Number(a === main) || a.localeCompare(b),
  )
  const currency = picked && currencies.includes(picked) ? picked : main

  const owned = data.assets.filter((a) => a.currency === currency && !a.sold)
  const sold = data.assets.filter((a) => a.currency === currency && a.sold)
  const banks = data.banks.filter((b) => b.currency === currency)
  const ownedAnywhere = data.assets.filter((a) => !a.sold)

  return (
    <>
      <PageHeader
        media={
          <PageIcon>
            <Vault />
          </PageIcon>
        }
        title="Assets"
        description="Everything you own, and what it’s worth."
        actions={
          <>
            {ownedAnywhere.length > 0 && <UpdateValues assets={ownedAnywhere} />}
            <AddAsset currency={all.length > 0 ? currency : undefined} />
          </>
        }
      />

      {data.assets.length === 0 && data.banks.length === 0 ? (
        <Empty className="border border-dashed">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Vault />
            </EmptyMedia>
            <EmptyTitle>Nothing here yet</EmptyTitle>
            <EmptyDescription>
              Add what you own, like savings, funds, gold, a flat or a car, and see what it comes to
              and how it grows. Only you can see it.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <AddAsset variant="outline" />
          </EmptyContent>
        </Empty>
      ) : (
        <>
          {currencies.length > 1 && (
            <Tabs
              value={currency}
              onValueChange={(next) => startTransition(() => setPicked(next as Currency))}
              className="mb-4"
            >
              <TabsList aria-label="Currency">
                {currencies.map((c) => (
                  <TabsTrigger key={c} value={c}>
                    {c}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          )}
          <ExpensePage
            stats={<Stats owned={owned} banks={banks} currency={currency} />}
            aside={
              <>
                <Breakdown owned={owned} banks={banks} currency={currency} />
                <Maturing owned={owned} today={today} />
                <About />
              </>
            }
          >
            <OverTime today={today} currency={currency} />
            <StaleNote owned={ownedAnywhere} today={today} />
            <ExpenseSection
              title="What you own"
              empty={
                owned.length + banks.length === 0 && {
                  icon: <Vault />,
                  title: 'Nothing you still own',
                  description: 'What you’ve sold is below.',
                }
              }
            >
              <ExpenseTable
                first="Asset"
                date="Updated"
                columns={['Put in', 'Gain']}
                amount="Value"
                actions={false}
              >
                {[
                  ...owned.map((a) => ({ cents: a.valueCents, row: <AssetRow key={a.id} asset={a} /> })),
                  ...banks.map((b) => ({ cents: b.balanceCents, row: <BankRow key={b.id} bank={b} /> })),
                ]
                  .sort((a, b) => b.cents - a.cents)
                  .map(({ row }) => row)}
              </ExpenseTable>
            </ExpenseSection>
            {sold.length > 0 && (
              <ExpenseSection title="Sold">
                <ExpenseTable
                  first="Asset"
                  date="Sold on"
                  columns={['Put in', 'Gain']}
                  amount="Sold for"
                  actions={false}
                >
                  {sold.map((a) => (
                    <AssetRow key={a.id} asset={a} />
                  ))}
                </ExpenseTable>
              </ExpenseSection>
            )}
          </ExpensePage>
        </>
      )}
    </>
  )
}

const sum = (values: Array<number>) => values.reduce((total, n) => total + n, 0)

function Stats({
  owned,
  banks,
  currency,
}: {
  owned: Array<Asset>
  banks: Array<Bank>
  currency: Currency
}) {
  const total = sum(owned.map((a) => a.valueCents)) + sum(banks.map((b) => b.balanceCents))
  // A gain needs a cost, so only what has one counts.
  const known = owned.filter((a) => a.investedCents !== null)
  const putIn = sum(known.map((a) => a.investedCents ?? 0))
  const gain = known.length ? gainOf(sum(known.map((a) => a.valueCents)), putIn) : null
  const of = known.length < owned.length ? `${known.length} of ${plural(owned.length, 'asset')}` : null
  return (
    // One under the other on phones: these run to crores.
    <StatGrid className="max-sm:[&>div]:grid-cols-1 max-sm:[&>div>*]:col-span-1!">
      <StatCard
        label="Total"
        icon={<Vault />}
        value={formatMoney(total, currency)}
        hint={[
          owned.length > 0 && plural(owned.length, 'asset'),
          banks.length > 0 && plural(banks.length, 'bank account'),
        ]
          .filter(Boolean)
          .join(' and ')}
      />
      <StatCard
        label="Put in"
        icon={<PiggyBank />}
        value={known.length ? formatMoney(putIn, currency) : ''}
        hint={known.length ? (of ? `Known for ${of}` : 'What it all cost you') : 'Add what you put in to see it'}
      />
      <StatCard
        label="Gain"
        icon={<TrendingUp />}
        tone={gain?.cents ? (gain.cents > 0 ? 'positive' : 'negative') : undefined}
        value={
          gain
            ? `${gain.cents > 0 ? '+' : gain.cents < 0 ? '−' : ''}${formatMoney(Math.abs(gain.cents), currency)}`
            : ''
        }
        hint={gain && gain.percent !== null ? `${formatPercent(gain.percent)} on what you put in` : undefined}
      />
    </StatGrid>
  )
}

const RANGES = [
  { months: 12, label: '1 year' },
  { months: 60, label: '5 years' },
] as const

function OverTime({ today, currency }: { today: string; currency: Currency }) {
  const [months, setMonths] = useState<12 | 60>(12)
  const { data } = useSuspenseQuery(convexQuery(api.assets.history, { today, currency, months }))
  // From when you first had something.
  const from = data.findIndex((p) => p.valueCents > 0)
  const points = from < 0 ? [] : data.slice(from)
  return (
    <Card role="region" aria-label="Value over time">
      <CardHeader>
        <CardTitle>Value over time</CardTitle>
        <CardDescription>At the end of each month, without your bank accounts.</CardDescription>
        <CardAction>
          <Tabs
            value={String(months)}
            onValueChange={(next) => startTransition(() => setMonths(next === '60' ? 60 : 12))}
          >
            <TabsList aria-label="How far back">
              {RANGES.map((range) => (
                <TabsTrigger key={range.months} value={String(range.months)}>
                  {range.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </CardAction>
      </CardHeader>
      <CardContent>
        {points.length > 1 ? (
          <ValueChart points={points} currency={currency} label="Your assets" />
        ) : (
          <p className="py-8 text-center text-sm text-muted-foreground">
            The line starts once there’s more than one month. Give an asset the day you got it and
            what you put in, and it starts from there.
          </p>
        )}
      </CardContent>
    </Card>
  )
}

/** One line when values set by hand are getting old, with the way to fix it. */
function StaleNote({ owned, today }: { owned: Array<Asset>; today: string }) {
  const stale = owned.filter(
    (a) => !a.ratePercent && daysBetween(a.valuedOn, today) > STALE_DAYS,
  )
  if (stale.length === 0) return null
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-highlight-border bg-highlight px-3.5 py-2.5 text-sm">
      <span>
        {stale.length === 1
          ? `${stale[0].name} was last valued on ${formatDate(stale[0].valuedOn)}.`
          : `${stale.length} values are more than ${STALE_DAYS} days old.`}
      </span>
      <UpdateValues assets={stale} size="sm" />
    </div>
  )
}

function AssetRow({ asset }: { asset: Asset }) {
  const gain = gainOf(asset.valueCents, asset.investedCents)
  return (
    <ExpenseRow
      icon={<AssetIcon kind={asset.kind} />}
      title={asset.name}
      href={`/assets/${asset.id}`}
      subtitle={[KIND_INFO[asset.kind].label, asset.heldAt].filter(Boolean).join(' · ')}
      // What moves by itself is always up to date.
      date={asset.sold ? asset.sold.date : asset.ratePercent ? null : asset.valuedOn}
      cells={[
        {
          value: asset.investedCents === null ? '—' : formatMoney(asset.investedCents, asset.currency),
          folded: null,
        },
        {
          value: gain ? (gain.percent === null ? '—' : formatPercent(gain.percent)) : '—',
          folded: null,
        },
      ]}
      amount={
        <>
          <span>{formatMoney(asset.valueCents, asset.currency)}</span>
          {gain && gain.cents !== 0 && (
            <SignedAmount cents={gain.cents} currency={asset.currency} className="text-xs" />
          )}
        </>
      }
    />
  )
}

function BankRow({ bank }: { bank: Bank }) {
  return (
    <ExpenseRow
      icon={
        <IconTile className="text-muted-foreground">
          <Landmark />
        </IconTile>
      }
      title={accountLabel(bank)}
      href={`/banks/${bank.id}`}
      subtitle="Bank account"
      date={null}
      cells={[
        { value: '—', folded: null },
        { value: '—', folded: null },
      ]}
      amount={
        <span className={bank.balanceCents < 0 ? 'text-destructive' : undefined}>
          {formatMoney(bank.balanceCents, bank.currency)}
        </span>
      }
    />
  )
}

/** How much of it is in each kind, largest first. */
function Breakdown({
  owned,
  banks,
  currency,
}: {
  owned: Array<Asset>
  banks: Array<Bank>
  currency: Currency
}) {
  const kinds = new Map<string, { label: string; color: string; cents: number }>()
  for (const asset of owned) {
    const row = kinds.get(asset.kind) ?? {
      label: KIND_INFO[asset.kind].label,
      color: assetStyle(asset.kind).color,
      cents: 0,
    }
    kinds.set(asset.kind, { ...row, cents: row.cents + asset.valueCents })
  }
  // An overdrawn account isn't part of what you have.
  const inBanks = sum(banks.map((b) => Math.max(b.balanceCents, 0)))
  if (inBanks > 0) kinds.set('bank', { label: 'Bank accounts', color: 'var(--accent)', cents: inBanks })
  const rows = [...kinds].filter(([, row]) => row.cents > 0).sort((a, b) => b[1].cents - a[1].cents)
  const total = sum(rows.map(([, row]) => row.cents))
  if (total === 0) return null
  return (
    <Card role="region" aria-label="Where it is">
      <CardHeader>
        <CardTitle>Where it is</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3">
        {rows.map(([kind, row]) => {
          const share = (row.cents / total) * 100
          return (
            <Progress
              key={kind}
              value={share}
              className="gap-y-1.5"
              style={{ '--progress': row.color } as React.CSSProperties}
            >
              <ProgressLabel className="font-normal">{row.label}</ProgressLabel>
              <ProgressValue className="text-foreground">
                {() => (
                  <>
                    {formatMoney(row.cents, currency)}
                    <span className="ml-1.5 text-xs text-faint">
                      {share < 1 ? '<1' : Math.round(share)}%
                    </span>
                  </>
                )}
              </ProgressValue>
            </Progress>
          )
        })}
      </CardContent>
    </Card>
  )
}

/** Deposits about to mature, or that have and are still listed. */
function Maturing({ owned, today }: { owned: Array<Asset>; today: string }) {
  const soon = owned
    .flatMap((asset) => {
      if (!asset.maturesOn) return []
      const days = daysBetween(today, asset.maturesOn)
      return days <= SOON_DAYS ? [{ asset, days, on: asset.maturesOn }] : []
    })
    .sort((a, b) => a.days - b.days)
  if (soon.length === 0) return null
  return (
    <Card role="region" aria-label="Maturing">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CalendarClock className="size-4 text-primary" aria-hidden="true" />
          Maturing
        </CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="grid gap-2.5">
          {soon.map(({ asset, days, on }) => (
            <li key={asset.id} className="flex items-baseline justify-between gap-3">
              <Link
                href={`/assets/${asset.id}`}
                className="truncate font-medium no-underline hover:text-primary"
              >
                {asset.name}
              </Link>
              <span className="shrink-0 text-xs text-muted-foreground">
                {days > 0
                  ? `in ${plural(days, 'day')}, ${formatDate(on)}`
                  : days === 0
                    ? 'today'
                    : `matured ${formatDate(on)}`}
              </span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}

function About() {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Vault className="size-4 text-primary" aria-hidden="true" />
          Keeping it up to date
        </CardTitle>
        <CardDescription>
          Once a month or so, press <span className="font-medium text-foreground">Update values</span>{' '}
          and change what moved; the line above keeps each month. Fixed deposits, and anything you
          give a yearly rate, move by themselves. Your bank accounts are counted from their own page.
          Only you see any of this.
        </CardDescription>
      </CardHeader>
    </Card>
  )
}
