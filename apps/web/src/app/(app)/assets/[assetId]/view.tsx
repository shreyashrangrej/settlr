'use client'

import { convexQuery, useConvexMutation } from '@convex-dev/react-query'
import { useSuspenseQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { Percent, PiggyBank, Trash2, TrendingUp, Undo2, Vault, X } from 'lucide-react'

import {
  assetStyle,
  EditAsset,
  MoveMoney,
  SellAsset,
  unitsText,
  UpdateValue,
  type Asset,
} from '#/components/assets'
import { labelTint } from '#/components/category'
import { ConfirmAction } from '#/components/confirm-action'
import { ExpensePage, PageIcon } from '#/components/expense-page'
import { SignedAmount, useAction } from '#/components/ledger'
import { useAppRouter } from '#/components/navigation-progress'
import { PageHeader } from '#/components/page-header'
import { StatCard, StatGrid } from '#/components/stat-card'
import { Button } from '#/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '#/components/ui/card'
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '#/components/ui/empty'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table'
import { ValueChart, type ValuePoint } from '#/components/value-chart'
import { useLocalToday } from '#/lib/local-today'
import {
  daysBetween,
  formatPercent,
  gainOf,
  KIND_INFO,
  monthEnds,
  valueOn,
} from '@settlr/shared/assets'
import { formatDate, formatMoney } from '@settlr/shared/format'
import type { FunctionReturnType } from 'convex/server'
import type { Id } from '@settlr/backend/convex/_generated/dataModel'
import { api } from '@settlr/backend/convex/_generated/api'

type Value = NonNullable<FunctionReturnType<typeof api.assets.get>>['values'][number]

/** One asset: what it's worth, how that's changed, and its details. */
export function AssetView({ assetId, today: serverToday }: { assetId: string; today: string }) {
  const today = useLocalToday(serverToday)
  const { data } = useSuspenseQuery(convexQuery(api.assets.get, { assetId, today }))
  // Deleted while open (here or in another tab).
  if (!data) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>This asset was deleted</EmptyTitle>
          <EmptyDescription>
            <Link href="/assets">Back to assets</Link>
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  const { asset, values } = data
  const { icon: Icon, color } = assetStyle(asset.kind)
  const gain = gainOf(asset.valueCents, asset.investedCents)
  const points = chartPoints(asset, values, today)

  return (
    <>
      <PageHeader
        back={{ fallback: '/assets', label: 'Back to assets' }}
        media={
          <PageIcon style={labelTint(color)}>
            <Icon />
          </PageIcon>
        }
        title={asset.name}
        description={[
          KIND_INFO[asset.kind].label,
          asset.heldAt,
          asset.sold && `sold on ${formatDate(asset.sold.date)}`,
        ]
          .filter(Boolean)
          .join(' · ')}
        actions={
          <>
            <EditAsset asset={asset} />
            {asset.sold ? (
              <UndoSale asset={asset} />
            ) : (
              <>
                <MoveMoney asset={asset} />
                <UpdateValue asset={asset} />
              </>
            )}
          </>
        }
      />

      <ExpensePage
        stats={
          // One under the other on phones: these run to crores.
          <StatGrid className="max-sm:[&>div]:grid-cols-1 max-sm:[&>div>*]:col-span-1!">
            <StatCard
              label={asset.sold ? 'Sold for' : 'Worth'}
              icon={<Vault />}
              value={formatMoney(asset.valueCents, asset.currency)}
              hint={
                asset.sold
                  ? formatDate(asset.sold.date)
                  : asset.ratePercent
                    ? 'Today'
                    : `Set on ${formatDate(asset.valuedOn)}`
              }
            />
            <StatCard
              label="Put in"
              icon={<PiggyBank />}
              value={
                asset.investedCents === null ? '' : formatMoney(asset.investedCents, asset.currency)
              }
              hint={
                asset.investedCents === null
                  ? 'Add it under Edit to see the gain'
                  : asset.boughtOn && `Since ${formatDate(asset.boughtOn)}`
              }
            />
            <StatCard
              label="Gain"
              icon={<TrendingUp />}
              tone={gain?.cents ? (gain.cents > 0 ? 'positive' : 'negative') : undefined}
              value={
                gain
                  ? `${gain.cents > 0 ? '+' : gain.cents < 0 ? '−' : ''}${formatMoney(Math.abs(gain.cents), asset.currency)}`
                  : ''
              }
              hint={gain && gain.percent !== null && formatPercent(gain.percent)}
            />
            {asset.ratePercent !== null && (
              <StatCard
                label={asset.kind === 'deposit' ? 'Interest' : 'Changes'}
                icon={<Percent />}
                value={`${asset.kind === 'deposit' ? `${asset.ratePercent}%` : formatPercent(asset.ratePercent)}`}
                hint={maturity(asset, today) ?? 'A year, by itself'}
              />
            )}
          </StatGrid>
        }
        aside={
          <>
            <Details asset={asset} />
            <div className="grid gap-1">
              {!asset.sold && <SellAsset asset={asset} />}
              <DeleteAsset asset={asset} />
            </div>
          </>
        }
      >
        <Card role="region" aria-label="Value over time">
          <CardHeader>
            <CardTitle>Value over time</CardTitle>
          </CardHeader>
          <CardContent>
            {points.length > 1 ? (
              <ValueChart points={points} currency={asset.currency} label={asset.name} />
            ) : (
              <p className="py-8 text-center text-sm text-muted-foreground">
                The line starts with its second value. Know what it was worth before? Press Update
                value and pick an earlier day.
              </p>
            )}
          </CardContent>
        </Card>
        <History asset={asset} values={values} />
      </ExpensePage>
    </>
  )
}

/**
 * Its values, with month ends in between when it moves by itself, up to
 * today or the day it was sold.
 */
function chartPoints(asset: Asset, values: Array<Value>, today: string): Array<ValuePoint> {
  if (values.length === 0) return []
  const first = values[0].date
  const end = asset.sold?.date ?? today
  const months = Math.min(Math.ceil(daysBetween(first, end) / 28) + 1, 600)
  const dates = new Set([
    ...values.map((v) => v.date),
    ...(asset.ratePercent ? monthEnds(end, Math.max(months, 1)) : [end]),
  ])
  const points = [...dates]
    .filter((date) => date >= first && date <= end)
    .sort()
    .map((date) => ({ date, valueCents: valueOn(asset, values, date) }))
  if (!asset.sold) return points
  return [
    ...points.filter((p) => p.date < end),
    { date: end, valueCents: asset.sold.amountCents },
  ]
}

function maturity(asset: Asset, today: string) {
  if (!asset.maturesOn) return null
  return `${asset.maturesOn < today ? 'Matured' : 'Until'} ${formatDate(asset.maturesOn)}`
}

function Details({ asset }: { asset: Asset }) {
  const rows = [
    ['Holding', unitsText(asset)],
    [
      'Price of one',
      asset.unitPrice !== null &&
        new Intl.NumberFormat(asset.currency === 'INR' ? 'en-IN' : 'en-US', {
          style: 'currency',
          currency: asset.currency,
          maximumFractionDigits: 4,
        }).format(asset.unitPrice),
    ],
    ['Held at', asset.heldAt],
    [asset.kind === 'deposit' ? 'Started on' : 'Got it on', asset.boughtOn && formatDate(asset.boughtOn)],
    ['Matures on', asset.maturesOn && formatDate(asset.maturesOn)],
    ['Currency', asset.currency],
  ].filter((row): row is [string, string] => Boolean(row[1]))
  return (
    <Card role="region" aria-label="Details">
      <CardHeader>
        <CardTitle>Details</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3">
        <dl className="grid gap-2">
          {rows.map(([label, value]) => (
            <div key={label} className="flex justify-between gap-3">
              <dt className="shrink-0 text-muted-foreground">{label}</dt>
              <dd className="min-w-0 truncate text-right tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        {asset.note && (
          <p className="border-t border-divider pt-3 wrap-anywhere whitespace-pre-wrap text-muted-foreground">
            {asset.note}
          </p>
        )}
      </CardContent>
    </Card>
  )
}

/** The values set for it, newest first, each with what changed since the one before. */
function History({ asset, values }: { asset: Asset; values: Array<Value> }) {
  const rows = values.map((value, i) => ({ value, before: values[i - 1] })).reverse()
  return (
    <Card className="gap-0 py-0" role="region" aria-label="History">
      <CardHeader className="border-b border-divider pt-3 pb-2.5">
        <CardTitle>History</CardTitle>
      </CardHeader>
      <Table className="table-fixed">
        <TableHeader>
          <TableRow>
            <TableHead>Date</TableHead>
            <TableHead className="text-right max-sm:hidden">Change</TableHead>
            <TableHead className="text-right">Value</TableHead>
            <TableHead className="w-12">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(({ value, before }, i) => (
            <TableRow key={value.id}>
              <TableCell className="truncate">
                {formatDate(value.date)}
                {value.bought && (
                  <span className="text-xs text-faint">
                    {asset.kind === 'deposit' ? ' · Started' : ' · Got it'}
                  </span>
                )}
              </TableCell>
              <TableCell className="text-right max-sm:hidden">
                {before ? (
                  <SignedAmount
                    cents={value.valueCents - before.valueCents}
                    currency={asset.currency}
                  />
                ) : (
                  <span className="text-faint">—</span>
                )}
              </TableCell>
              <TableCell className="text-right font-medium tabular-nums">
                {formatMoney(value.valueCents, asset.currency)}
                {/* Under the value on phones, where there's no room for a column. */}
                {before && (
                  <SignedAmount
                    cents={value.valueCents - before.valueCents}
                    currency={asset.currency}
                    className="block text-xs sm:hidden"
                  />
                )}
              </TableCell>
              <TableCell className="pl-0 text-right">
                {/* The latest is what it's worth, and the cost is under Edit. */}
                {i > 0 && !value.bought && <DeleteValue asset={asset} value={value} />}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  )
}

function DeleteValue({ asset, value }: { asset: Asset; value: Value }) {
  const remove = useConvexMutation(api.assets.removeValue)
  const { run } = useAction(remove, { success: 'Value deleted', toastErrors: true })
  return (
    <ConfirmAction
      title={`Delete the value on ${formatDate(value.date)}?`}
      description={`${formatMoney(value.valueCents, asset.currency)} leaves the history. What it’s worth now stays.`}
      onConfirm={async () => Boolean(await run({ valueId: value.id }))}
      trigger={
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Delete the value on ${formatDate(value.date)}`}
          title="Delete"
        >
          <X />
        </Button>
      }
    />
  )
}

function UndoSale({ asset }: { asset: Asset }) {
  const unsell = useConvexMutation(api.assets.unsell)
  const { run, pending } = useAction(unsell, { success: `${asset.name} is yours again`, toastErrors: true })
  return (
    <Button
      variant="outline"
      disabled={pending}
      onClick={() => run({ assetId: asset.id as Id<'assets'> })}
    >
      <Undo2 />
      Undo sale
    </Button>
  )
}

function DeleteAsset({ asset }: { asset: Asset }) {
  const remove = useConvexMutation(api.assets.remove)
  const router = useAppRouter()
  const { run } = useAction(remove, { success: `${asset.name} deleted`, toastErrors: true })
  return (
    <ConfirmAction
      title={`Delete ${asset.name}?`}
      description={
        asset.sold
          ? 'It and its history are gone for good.'
          : 'It and its history are gone for good. If you sold it, mark it as sold instead to keep what it made.'
      }
      onConfirm={async () => {
        if (!(await run({ assetId: asset.id as Id<'assets'> }))) return false
        router.push('/assets')
        return true
      }}
      trigger={
        <Button
          variant="ghost"
          size="sm"
          className="justify-self-start text-muted-foreground hover:text-destructive"
        >
          <Trash2 />
          Delete asset
        </Button>
      }
    />
  )
}
