'use client'

import { convexQuery, useConvexMutation } from '@convex-dev/react-query'
import { useSuspenseQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { Pause, Play, Plus, Repeat, Trash2 } from 'lucide-react'

import { CategoryIcon } from '#/components/category'
import { ConfirmAction } from '#/components/confirm-action'
import { EditDialog } from '#/components/edit-dialog'
import { FormDialog } from '#/components/form-dialog'
import { useAction } from '#/components/ledger'
import { PageHeader } from '#/components/page-header'
import { PaymentMethodTag } from '#/components/payment-method'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import { Card } from '#/components/ui/card'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '#/components/ui/empty'
import { formatDate, formatMoney } from '@settlr/shared/format'
import { api } from '@settlr/backend/convex/_generated/api'
import { RecurringForm } from './form'

const EVERY = { weekly: 'Every week', monthly: 'Every month', yearly: 'Every year' } as const

export function RecurringView({ today }: { today: string }) {
  const { data: rows } = useSuspenseQuery(convexQuery(api.recurring.list, {}))
  const setPaused = useAction(useConvexMutation(api.recurring.setPaused), { toastErrors: true })
  const remove = useAction(useConvexMutation(api.recurring.remove), {
    success: 'Stopped repeating',
    toastErrors: true,
  })

  return (
    <>
      <PageHeader
        title="Recurring"
        description="Rent, subscriptions and other bills Settlr adds for you on each due date."
        actions={
          <FormDialog
            trigger={<Button />}
            label={
              <>
                <Plus />
                New personal repeat
              </>
            }
            title="A personal expense that repeats"
            description="For one with a friend or a group, add it there and pick how often it repeats."
          >
            {(close) => <RecurringForm today={today} onSaved={close} />}
          </FormDialog>
        }
      />
      {rows.length === 0 ? (
        <Empty className="rounded-xl border border-dashed">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Repeat />
            </EmptyMedia>
            <EmptyTitle>Nothing repeats yet</EmptyTitle>
            <EmptyDescription>
              When you add an expense, pick “Every month” under Repeats, or set up a personal one here.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <Card className="p-0">
          <ul className="m-0 list-none p-0">
            {rows.map((r) => (
              <li key={r.id} className="flex items-center gap-3 border-t border-divider px-3.5 py-3 max-sm:gap-2 first:border-t-0">
                <CategoryIcon category={r.category} customCategory={r.customCategory} />
                <div className="grid min-w-0 flex-1 gap-0.5">
                  <span className="flex min-w-0 items-center gap-2 font-medium">
                    <span className="truncate">{r.description}</span>
                    <PaymentMethodTag method={r.paymentMethod} />
                    {r.paused && <Badge variant="outline">Paused</Badge>}
                  </span>
                  <span className="truncate text-xs text-muted-foreground">
                    {EVERY[r.frequency]} ·{' '}
                    {r.where ? <Link href={r.href}>{r.where}</Link> : 'Personal'}
                    {!r.paused && ` · next ${r.nextDate <= today ? 'today' : formatDate(r.nextDate)}`}
                  </span>
                  {/* Beside the buttons there's no room for it on a phone. */}
                  <span className="font-medium tabular-nums sm:hidden">{formatMoney(r.amountCents, r.currency)}</span>
                </div>
                <span className="font-medium tabular-nums max-sm:hidden">{formatMoney(r.amountCents, r.currency)}</span>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={r.paused ? `Resume ${r.description}` : `Pause ${r.description}`}
                  title={r.paused ? 'Resume' : 'Pause'}
                  disabled={setPaused.pending}
                  onClick={() => void setPaused.run({ recurringId: r.id, paused: !r.paused })}
                >
                  {r.paused ? <Play /> : <Pause />}
                </Button>
                <EditDialog
                  label={`Edit ${r.description}`}
                  title="Edit recurring expense"
                  description="Applies from the next date on. Only “Paid with” also changes on expenses it already added."
                >
                  {(close) => <RecurringForm today={today} row={r} onSaved={close} />}
                </EditDialog>
                <ConfirmAction
                  title={`Stop repeating “${r.description}”?`}
                  description="Expenses it already added stay. No new ones are added."
                  confirmLabel="Stop"
                  onConfirm={async () => Boolean(await remove.run({ recurringId: r.id }))}
                  trigger={
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Stop repeating ${r.description}`}
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 />
                    </Button>
                  }
                />
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  )
}
