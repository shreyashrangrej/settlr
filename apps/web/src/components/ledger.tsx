'use client'

import { useState } from 'react'
import { toast } from 'sonner'

import { Users } from 'lucide-react'

import { avatarTint, groupColor, hashIndex, labelTint } from '#/components/category'
import { Avatar, AvatarFallback } from '#/components/ui/avatar'
import { Badge } from '#/components/ui/badge'
import { useAppRouter } from '#/components/navigation-progress'
import { errorMessage } from '#/lib/errors'
import { isProMessage } from '#/lib/pro'
import type { Friend, GroupSummary } from '#/lib/types'
import { formatMoney, plural } from '@settlr/shared/format'
import type { Currency } from '@settlr/shared/schemas'
import { cn } from '#/lib/utils'

// Small pieces shared by the friends, groups and personal pages.

/**
 * Runs a mutation with pending and error state for a form or button. On
 * success it shows `success` as a toast. On failure the message is in
 * `error` for a form to show next to its fields, or, with `toastErrors`
 * (for buttons and dialogs that have nowhere to show it), a toast; as text,
 * it's the toast's title, with the reason under it. A
 * refusal because something is part of Settlr Pro always gets a toast
 * with an Upgrade button too.
 */
export function useAction<Args extends Array<unknown>, Result>(
  action: (...args: Args) => Promise<Result>,
  { success, toastErrors }: { success?: string; toastErrors?: boolean | string } = {},
) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const router = useAppRouter()

  // Resolves to the action's result, or null if it failed.
  async function run(...args: Args): Promise<{ value: Result } | null> {
    setPending(true)
    setError(null)
    try {
      const value = await action(...args)
      if (success) toast.success(success)
      return { value }
    } catch (err) {
      const message = errorMessage(err)
      setError(message)
      if (isProMessage(message)) {
        toast(message, {
          id: 'settlr-pro',
          action: { label: 'Upgrade', onClick: () => router.push('/pro') },
        })
      } else if (typeof toastErrors === 'string') toast.error(toastErrors, { description: message })
      else if (toastErrors) toast.error(message)
      return null
    } finally {
      setPending(false)
    }
  }

  return { run, pending, error, setError }
}

/**
 * An amount coloured by direction: blue is owed to you, orange is what you
 * owe. The sign is always shown too, so it never relies on colour alone.
 */
export function SignedAmount({
  cents,
  currency,
  className,
}: {
  cents: number
  currency: Currency
  className?: string
}) {
  return (
    <span
      className={cn(
        'font-medium whitespace-nowrap tabular-nums',
        cents > 0 ? 'text-positive' : cents < 0 ? 'text-destructive' : 'text-muted-foreground',
        className,
      )}
    >
      {cents > 0 ? '+' : cents < 0 ? '−' : ''}
      {formatMoney(Math.abs(cents), currency)}
    </span>
  )
}

/** "They owe you $12.00" / "You owe $4.50" / "Settled up", per currency. */
export function BalanceText({
  balances,
  them = 'They',
  className,
}: {
  balances: Partial<Record<string, number>>
  them?: string
  className?: string
}) {
  const entries = Object.entries(balances).filter(
    (entry): entry is [string, number] => Boolean(entry[1]),
  )
  if (entries.length === 0) {
    return <span className={cn('text-muted-foreground', className)}>Settled up</span>
  }
  return (
    <span className={cn('grid justify-items-end gap-0.5', className)}>
      {entries.map(([currency, cents]) => (
        <span key={currency} className="text-muted-foreground">
          {cents > 0 ? `${them} owe${them === 'They' ? '' : 's'} you ` : 'You owe '}
          <span
            className={cn(
              'font-medium tabular-nums',
              cents > 0 ? 'text-positive' : 'text-destructive',
            )}
          >
            {formatMoney(Math.abs(cents), currency as Currency)}
          </span>
        </span>
      ))}
    </span>
  )
}

// Avatar hues, picked from the name so a person keeps their colour. They're
// drawn as Gr8r Studio's avatar tint (see `avatarTint`), so they suit both
// themes.
const AVATAR_HUES = [
  'var(--blue)',
  'var(--amber)',
  'var(--green)',
  'var(--rose)',
  'var(--violet)',
  'var(--teal)',
]

export function PersonAvatar({
  name,
  size = 'default',
  me = false,
  className,
}: {
  name: string
  size?: 'default' | 'sm' | 'lg'
  /** The signed-in user, who gets the brand colour. */
  me?: boolean
  className?: string
}) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join('')
  return (
    <Avatar size={size} className={className}>
      <AvatarFallback
        className={cn('uppercase', me ? 'bg-primary-soft text-primary' : '')}
        style={me ? undefined : avatarTint(AVATAR_HUES[hashIndex(name, AVATAR_HUES.length)])}
      >
        {initials || '?'}
      </AvatarFallback>
    </Avatar>
  )
}

/** Totals per currency, e.g. the sum of what all friends owe you. */
export function sumBalances(list: Array<Partial<Record<string, number>>>) {
  const owed: Record<string, number> = {}
  const owe: Record<string, number> = {}
  for (const balances of list) {
    for (const [currency, cents] of Object.entries(balances)) {
      if (!cents) continue
      const bucket = cents > 0 ? owed : owe
      bucket[currency] = (bucket[currency] ?? 0) + Math.abs(cents)
    }
  }
  return { owed, owe }
}

/** Whether a friend is connected on Settlr, or has a request out. */
export function FriendStatusBadge({
  status,
}: {
  status: 'linked' | 'pending' | 'declined' | null
}) {
  if (status === 'linked') return <Badge>On Settlr</Badge>
  if (status === 'pending') return <Badge variant="secondary">Request sent</Badge>
  if (status === 'declined') return <Badge variant="outline">Request declined</Badge>
  return null
}

// One line in the balances list: a friend (per currency) or a group you
// aren't square in. Positive `cents` is owed to you.
export type Balance = {
  key: string
  kind: 'friend' | 'group'
  name: string
  sub: string
  href: string
  // Where to record paying it off: the friend's payment form, or the
  // group's settle-up plan.
  settleHref: string
  cents: number
  currency: Currency
  // Groups have a colour; friends get a person avatar.
  color?: string
}

/** Every open balance: each friend per currency, and each group you aren't square in. Largest first. */
export function toBalances(friends: Array<Friend>, groups: Array<GroupSummary>) {
  const rows: Array<Balance> = []
  for (const friend of friends) {
    for (const [currency, cents] of Object.entries(friend.balances)) {
      if (!cents) continue
      rows.push({
        key: `f:${friend.id}:${currency}`,
        kind: 'friend',
        name: friend.name,
        sub: 'Friend',
        href: `/friends/${friend.id}`,
        settleHref: `/friends/${friend.id}?tab=payment`,
        cents,
        currency: currency as Currency,
      })
    }
  }
  for (const group of groups) {
    if (!group.myNetCents) continue
    rows.push({
      key: `g:${group.id}`,
      kind: 'group',
      name: group.name,
      sub: `Group · ${plural(group.memberCount, 'person', 'people')}`,
      href: `/groups/${group.id}`,
      settleHref: `/groups/${group.id}#settle-up`,
      cents: group.myNetCents,
      currency: group.currency,
      color: groupColor(group.id),
    })
  }
  return rows.sort((a, b) => Math.abs(b.cents) - Math.abs(a.cents))
}

/** A friend's avatar, or a group's colour tile. */
export function BalanceAvatar({
  balance,
  size = 'default',
  className,
}: {
  balance: Pick<Balance, 'name' | 'color'>
  size?: 'sm' | 'default' | 'lg'
  className?: string
}) {
  if (!balance.color) {
    return <PersonAvatar name={balance.name} size={size} className={className} />
  }
  return (
    <span
      aria-hidden="true"
      className={cn(
        'grid shrink-0 place-items-center',
        size === 'sm' && 'size-5.5 rounded-md [&_svg]:size-3',
        size === 'default' && 'size-7 rounded-md [&_svg]:size-3.5',
        size === 'lg' && 'size-9 rounded-lg [&_svg]:size-4.5',
        className,
      )}
      style={labelTint(balance.color)}
    >
      <Users />
    </span>
  )
}
