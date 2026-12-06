'use client'

import { useState } from 'react'
import { useConvexMutation } from '@convex-dev/react-query'
import { toast } from 'sonner'
import { Copy, MessageCircle, Send } from 'lucide-react'

import { Button, buttonVariants } from '#/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '#/components/ui/dialog'
import { FieldError } from '#/components/ui/field'
import { Spinner } from '#/components/ui/spinner'
import { Textarea } from '#/components/ui/textarea'
import { errorMessage } from '#/lib/errors'
import { cn } from '#/lib/utils'
import { formatMoney } from '@settlr/shared/format'
import type { Currency } from '@settlr/shared/schemas'
import { payRequestMessage, settlePlanMessage, whatsappLink } from '@settlr/shared/share'
import type { Id } from '@settlr/backend/convex/_generated/dataModel'
import { api } from '@settlr/backend/convex/_generated/api'

type Request =
  | { kind: 'group'; groupId: string; groupName: string; memberId: string }
  | { kind: 'friend'; friendId: string }

/**
 * "Request on WhatsApp": makes the person a pay link (what they owe, what
 * for, a UPI button and "I've paid", no sign-in) and a message with it,
 * which opens in WhatsApp to send, or copies for anywhere else.
 */
export function PayRequest({
  request,
  name,
  amountCents,
  currency,
  size = 'sm',
}: {
  request: Request
  name: string
  amountCents: number
  currency: Currency
  size?: 'sm' | 'default'
}) {
  const forMember = useConvexMutation(api.payLinks.forGroupMember)
  const forFriend = useConvexMutation(api.payLinks.forFriend)
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [url, setUrl] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function makeLink() {
    setError(null)
    setUrl(null)
    try {
      const token =
        request.kind === 'group'
          ? await forMember({ groupId: request.groupId as Id<'groups'>, memberId: request.memberId })
          : await forFriend({ friendId: request.friendId as Id<'friends'>, currency })
      const link = `${window.location.origin}/pay/${token}`
      setUrl(link)
      setText(
        payRequestMessage({
          toName: name,
          amount: formatMoney(amountCents, currency),
          where: request.kind === 'group' ? request.groupName : null,
          url: link,
        }),
      )
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) void makeLink()
      }}
    >
      <DialogTrigger
        render={
          <Button
            variant="ghost"
            size={size === 'sm' ? 'icon-sm' : 'default'}
            aria-label={`Request ${formatMoney(amountCents, currency)} from ${name}`}
            title={`Request from ${name}`}
          />
        }
      >
        <MessageCircle />
        {size === 'default' && 'Request'}
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            Ask {name} for {formatMoney(amountCents, currency)}
          </DialogTitle>
          <DialogDescription>
            The link shows what it’s for and how to pay, without signing in. When they say
            they’ve paid, you confirm it here.
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <FieldError>{error}</FieldError>
        ) : !url ? (
          <Spinner className="mx-auto my-6" />
        ) : (
          <div className="grid gap-3">
            <Textarea
              aria-label="Message"
              value={text}
              rows={4}
              onChange={(e) => setText(e.target.value)}
            />
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                variant="outline"
                onClick={async () => {
                  await navigator.clipboard?.writeText(text)
                  toast.success('Message copied')
                }}
              >
                <Copy />
                Copy
              </Button>
              <a
                href={whatsappLink(text)}
                target="_blank"
                rel="noreferrer"
                className={cn(buttonVariants(), 'no-underline')}
              >
                <Send />
                Send on WhatsApp
              </a>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

/** The group's settle-up plan, as a message for the group's chat. */
export function SharePlan({
  groupName,
  currency,
  lines,
}: {
  groupName: string
  currency: Currency
  lines: Array<{ from: string; to: string; amountCents: number }>
}) {
  const text = settlePlanMessage({
    groupName,
    lines: lines.map((l) => ({ ...l, amount: formatMoney(l.amountCents, currency) })),
  })
  return (
    <a
      href={whatsappLink(text)}
      target="_blank"
      rel="noreferrer"
      className={cn(
        buttonVariants({ variant: 'ghost', size: 'sm' }),
        'w-fit text-muted-foreground no-underline',
      )}
    >
      <Send />
      Share plan on WhatsApp
    </a>
  )
}
