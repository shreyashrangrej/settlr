'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { convexQuery, useConvexMutation } from '@convex-dev/react-query'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Check, CircleCheck, Copy, Send, Trash2 } from 'lucide-react'

import { ConfirmAction } from '#/components/confirm-action'
import { PersonAvatar, useAction } from '#/components/ledger'
import { useAppRouter } from '#/components/navigation-progress'
import { Button, buttonVariants } from '#/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '#/components/ui/card'
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '#/components/ui/empty'
import { FieldError } from '#/components/ui/field'
import { Spinner } from '#/components/ui/spinner'
import { cn } from '#/lib/utils'
import { formatDate, formatMoney, memberName, plural } from '@settlr/shared/format'
import { whatsappLink } from '@settlr/shared/share'
import { api } from '@settlr/backend/convex/_generated/api'

// Who you are at this bill, remembered in this browser.
const whoKey = (token: string) => `settlr_bill_${token}`
function readWho(token: string) {
  try {
    return localStorage.getItem(whoKey(token))
  } catch {
    return null
  }
}
function saveWho(token: string, id: string) {
  try {
    localStorage.setItem(whoKey(token), id)
  } catch {
    // Private mode: it's asked again next time.
  }
}

export function BillView({ token }: { token: string }) {
  const { data, isPending } = useQuery(convexQuery(api.bills.get, { token }))
  const claim = useAction(useConvexMutation(api.bills.claim), { toastErrors: true })
  const save = useAction(useConvexMutation(api.bills.save))
  const remove = useAction(useConvexMutation(api.bills.remove), { toastErrors: true })
  const router = useAppRouter()
  const [who, setWho] = useState<string | null>(null)
  const [url, setUrl] = useState('')
  useEffect(() => {
    setWho(readWho(token))
    setUrl(window.location.href)
  }, [token])

  if (isPending) return <Spinner className="mx-auto mt-10" />
  if (!data) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>This bill is gone</EmptyTitle>
          <EmptyDescription>It may have been deleted. Ask whoever shared it.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  const me = who && data.members.some((m) => m.id === who) ? who : data.viewerMemberId
  const name = (id: string) => memberName(data.members, id)
  const pick = (id: string) => {
    setWho(id)
    saveWho(token, id)
  }
  const shareText = `Tap what you had on “${data.description}” (${data.groupName}): ${url}`

  return (
    <div className="mx-auto grid w-full max-w-xl gap-4 px-4 py-6 sm:px-6">
      <header className="grid gap-1">
        <p className="m-0 text-xs text-muted-foreground">
          {data.groupName} · {formatDate(data.date)} · {name(data.paidBy)} paid
        </p>
        <h1 className="m-0 flex items-baseline justify-between gap-3 text-2xl font-semibold">
          <span className="min-w-0 truncate">{data.description}</span>
          <span className="tabular-nums">{formatMoney(data.totalCents, data.currency)}</span>
        </h1>
      </header>

      {data.saved ? (
        <p role="status" className="m-0 flex items-center gap-2 rounded-lg bg-tile px-3 py-2.5 text-sm">
          <CircleCheck className="size-4 text-positive" />
          Saved as an expense in {data.groupName}.
          {data.groupId && (
            <Link href={`/groups/${data.groupId}`} className="ml-auto">
              Open the group
            </Link>
          )}
        </p>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Who are you?</CardTitle>
            <CardDescription>Then tap everything you had. Shared items split evenly.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-1.5">
            {data.members.map((m) => (
              <button
                key={m.id}
                type="button"
                aria-pressed={me === m.id}
                onClick={() => pick(m.id)}
                className={cn(
                  'flex items-center gap-1.5 rounded-md border px-2 py-1 text-sm transition-colors duration-140',
                  me === m.id ? 'border-primary bg-primary-soft' : 'text-muted-foreground hover:bg-muted',
                )}
              >
                <PersonAvatar name={m.name} size="sm" />
                {m.name}
              </button>
            ))}
          </CardContent>
        </Card>
      )}

      <Card className="p-0">
        <ul className="m-0 list-none p-0" aria-label="Items">
          {data.items.map((item, i) => {
            const mine = me !== null && item.memberIds.includes(me)
            return (
              <li key={i} className="border-b border-divider last:border-b-0">
                <button
                  type="button"
                  aria-pressed={mine}
                  aria-label={`${item.name}, ${formatMoney(item.amountCents, data.currency)}`}
                  disabled={!me || data.saved || claim.pending}
                  onClick={() =>
                    void claim.run({ token, itemIndex: i, memberId: me!, claimed: !mine })
                  }
                  className={cn(
                    'flex w-full items-center gap-3 px-3.5 py-3 text-left text-sm transition-colors duration-140',
                    mine ? 'bg-primary-soft' : 'enabled:hover:bg-muted/60',
                  )}
                >
                  <span
                    className={cn(
                      'grid size-5 shrink-0 place-items-center rounded-md border [&_svg]:size-3.5',
                      mine && 'border-primary bg-primary text-primary-foreground',
                    )}
                  >
                    {mine && <Check />}
                  </span>
                  <span className="grid min-w-0 flex-1">
                    <span className="truncate font-medium">{item.name}</span>
                    <span className="truncate text-xs text-faint">
                      {item.memberIds.length ? item.memberIds.map(name).join(', ') : 'Nobody yet'}
                    </span>
                  </span>
                  <span className="font-medium tabular-nums">
                    {formatMoney(item.amountCents, data.currency)}
                  </span>
                </button>
              </li>
            )
          })}
          {data.extraCents !== 0 && (
            <li className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm text-muted-foreground">
              <span>{data.extraCents > 0 ? 'Tax, tip and service' : 'Discount'}, shared by what each had</span>
              <span className="tabular-nums">{formatMoney(data.extraCents, data.currency)}</span>
            </li>
          )}
        </ul>
      </Card>

      {Object.keys(data.owed).length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>So far</CardTitle>
            <CardDescription>
              {data.unclaimed === 0
                ? 'Every item is claimed.'
                : `${plural(data.unclaimed, 'item')} still to claim.`}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="m-0 grid list-none gap-2 p-0">
              {data.members
                .filter((m) => data.owed[m.id])
                .map((m) => (
                  <li key={m.id} className="flex items-center gap-2.5 text-sm">
                    <PersonAvatar name={m.name} size="sm" />
                    <span className="flex-1 truncate">{m.name}</span>
                    <span className="font-medium tabular-nums">
                      {formatMoney(data.owed[m.id], data.currency)}
                    </span>
                  </li>
                ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {!data.saved && (
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={whatsappLink(shareText)}
            target="_blank"
            rel="noreferrer"
            className={cn(buttonVariants({ variant: 'outline' }), 'no-underline')}
          >
            <Send />
            Share on WhatsApp
          </a>
          <Button
            variant="outline"
            onClick={async () => {
              await navigator.clipboard?.writeText(url || window.location.href)
              toast.success('Link copied')
            }}
          >
            <Copy />
            Copy link
          </Button>
          <span className="flex-1" />
          {data.viewerMemberId && (
            <>
              <ConfirmAction
                trigger={
                  <Button variant="ghost" size="icon" aria-label="Delete bill">
                    <Trash2 />
                  </Button>
                }
                title="Delete this bill?"
                description="The link stops working and nothing is added to the group."
                onConfirm={async () => {
                  if (!(await remove.run({ billId: data.id }))) return false
                  router.push(data.groupId ? `/groups/${data.groupId}` : '/groups')
                  return true
                }}
              />
              <Button
                disabled={data.unclaimed > 0 || save.pending}
                onClick={async () => {
                  if (await save.run({ billId: data.id })) {
                    toast.success('Expense added')
                    if (data.groupId) router.push(`/groups/${data.groupId}`)
                  }
                }}
              >
                {save.pending && <Spinner />}
                Save as expense
              </Button>
            </>
          )}
        </div>
      )}
      {save.error && <FieldError>{save.error}</FieldError>}
      {!data.viewerMemberId && !data.saved && (
        <p className="m-0 text-xs text-faint">
          Once every item is claimed, someone in the group saves it in Settlr.
        </p>
      )}
    </div>
  )
}
