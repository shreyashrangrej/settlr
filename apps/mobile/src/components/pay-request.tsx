import { api } from '@settlr/backend/convex/_generated/api'
import type { Id } from '@settlr/backend/convex/_generated/dataModel'
import type { Currency } from '@settlr/shared/schemas'
import { payRequestMessage } from '@settlr/shared/share'
import { useMutation } from 'convex/react'
import { useState } from 'react'

import { ShareSheet } from '@/components/share-sheet'
import { errorText } from '@/lib/actions'
import { SITE_URL } from '@/lib/auth-client'
import { firstName, money } from '@/lib/format'

export type PayRequestTarget =
  | { kind: 'group'; groupId: string; groupName: string; memberId: string }
  | { kind: 'friend'; friendId: string }

/**
 * "Request on WhatsApp": makes the person a pay link (what they owe, what
 * for, UPI and "I've paid", no sign-in needed) and a message with it.
 * Returns the sheet and `start`, which opens it.
 */
export function usePayRequest() {
  const forMember = useMutation(api.payLinks.forGroupMember)
  const forFriend = useMutation(api.payLinks.forFriend)
  const [open, setOpen] = useState(false)
  const [who, setWho] = useState('')
  const [text, setText] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function start(request: PayRequestTarget, name: string, amountCents: number, currency: Currency) {
    setWho(name)
    setText(null)
    setError(null)
    setOpen(true)
    try {
      const token =
        request.kind === 'group'
          ? await forMember({ groupId: request.groupId as Id<'groups'>, memberId: request.memberId })
          : await forFriend({ friendId: request.friendId as Id<'friends'>, currency })
      setText(
        payRequestMessage({
          toName: name,
          amount: money(amountCents, currency),
          where: request.kind === 'group' ? request.groupName : null,
          url: `${SITE_URL}/pay/${token}`,
        }),
      )
    } catch (err) {
      setError(errorText(err))
    }
  }

  const sheet = (
    <ShareSheet
      open={open}
      onClose={() => setOpen(false)}
      title={`Ask ${firstName(who)} to pay`}
      hint="The link shows what it’s for and how to pay, without signing in. When they say they’ve paid, you confirm it."
      text={text}
      onChangeText={setText}
      error={error}
    />
  )
  return { start, sheet }
}
