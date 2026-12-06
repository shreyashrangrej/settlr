'use client'

import { convexQuery, useConvexMutation } from '@convex-dev/react-query'
import { useQuery } from '@tanstack/react-query'
import { CircleCheck, Clock } from 'lucide-react'

import { useAction } from '#/components/ledger'
import { UpiPay } from '#/components/upi'
import { Button } from '#/components/ui/button'
import { Card, CardHeader, CardTitle } from '#/components/ui/card'
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '#/components/ui/empty'
import { FieldError } from '#/components/ui/field'
import { Spinner } from '#/components/ui/spinner'
import { formatDate, formatMoney } from '@settlr/shared/format'
import { api } from '@settlr/backend/convex/_generated/api'

export function PayLinkView({ token }: { token: string }) {
  const { data, isPending } = useQuery(convexQuery(api.payLinks.get, { token }))
  const markPaid = useAction(useConvexMutation(api.payLinks.markPaid))
  if (isPending) return <Spinner className="mx-auto mt-10" />
  if (!data) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>This link doesn’t work</EmptyTitle>
          <EmptyDescription>Ask whoever sent it for a new one.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  const payee = data.payeeName.split(/\s+/)[0] || data.payeeName
  const amount = formatMoney(data.amountCents, data.currency)
  return (
    <div className="mx-auto grid w-full max-w-lg gap-4 px-4 py-8 sm:px-6">
      <header className="grid gap-1 text-center">
        <p className="m-0 text-sm text-muted-foreground">
          Hi {data.payerName}! {data.where ? `For ${data.where}, you` : 'You'} owe {data.payeeName}
        </p>
        <h1 className="m-0 text-[2.5rem] leading-tight font-semibold tracking-[-0.03em] tabular-nums">
          {amount}
        </h1>
      </header>

      {data.pending ? (
        <p
          role="status"
          className="m-0 flex items-center justify-center gap-2 rounded-lg bg-tile px-3 py-2.5 text-sm"
        >
          <Clock className="size-4 text-muted-foreground" />
          You said you’ve paid. {payee} will confirm it.
        </p>
      ) : data.amountCents === 0 ? (
        <p
          role="status"
          className="m-0 flex items-center justify-center gap-2 rounded-lg bg-tile px-3 py-2.5 text-sm"
        >
          <CircleCheck className="size-4 text-positive" />
          You’re all square with {payee}.
        </p>
      ) : (
        <div className="grid justify-items-center gap-2">
          <div className="flex flex-wrap justify-center gap-2">
            {data.upiId && data.currency === 'INR' && (
              <UpiPay
                upiId={data.upiId}
                name={data.payeeName}
                amountCents={data.amountCents}
                note={data.where ? `Settlr: ${data.where}` : 'Settlr settle-up'}
              />
            )}
            <Button
              disabled={markPaid.pending}
              onClick={() => void markPaid.run({ token })}
            >
              {markPaid.pending ? <Spinner /> : <CircleCheck />}
              I’ve paid
            </Button>
          </div>
          <p className="m-0 text-center text-xs text-muted-foreground">
            Pay {payee} however you like, then tap “I’ve paid” so they can confirm it.
          </p>
          {markPaid.error && <FieldError>{markPaid.error}</FieldError>}
        </div>
      )}

      {data.lines.length > 0 && (
        <Card className="p-0">
          <CardHeader className="p-3.5">
            <CardTitle>What it’s for</CardTitle>
          </CardHeader>
          <ul className="m-0 list-none p-0">
            {data.lines.map((line, i) => (
              <li key={i} className="flex items-center gap-3 border-t border-divider px-3.5 py-2.5 text-sm">
                <span className="grid min-w-0 flex-1">
                  <span className="truncate font-medium">{line.description}</span>
                  <span className="truncate text-xs text-faint">
                    {formatDate(line.date)} · {formatMoney(line.amountCents, data.currency)} in all
                    {line.paidByThem ? ' · you paid' : ''}
                  </span>
                </span>
                <span className="text-right tabular-nums">
                  <span className="block font-medium">{formatMoney(line.shareCents, data.currency)}</span>
                  <span className="block text-xs text-faint">your share</span>
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <p className="m-0 text-center text-xs text-faint">Shared from Settlr, the app {payee} splits expenses with.</p>
    </div>
  )
}
