'use client'

import { ArrowUpRight, Ellipsis, Users, Wallet } from 'lucide-react'

import { CategoryIcon, categoryName, groupColor, labelTint } from '#/components/category'
import { ExpenseRow, YourShare } from '#/components/expense-list'
import { PersonAvatar } from '#/components/ledger'
import { useAppRouter } from '#/components/navigation-progress'
import { ReceiptLink } from '#/components/receipts'
import { Button } from '#/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { formatMoney } from '@settlr/shared/format'
import type { FunctionReturnType } from 'convex/server'
import { api } from '@settlr/backend/convex/_generated/api'
import { isPending } from '@settlr/backend/optimistic'

// A row for an expense from any source (a group, a friend or personal):
// All expenses and a credit card's bill. It links to where the expense
// lives, which is where it's edited.

type Item = FunctionReturnType<typeof api.expenses.month>['items'][number]

/** Where an expense lives, which is also where it's edited. */
function whereHref(item: Item) {
  if (item.source === 'group') return `/groups/${item.where?.id}`
  if (item.source === 'friend') return `/friends/${item.where?.id}`
  return `/personal?month=${item.date.slice(0, 7)}`
}

export function AllExpenseRow({ item }: { item: Item }) {
  const where =
    item.source === 'personal' ? (
      <span className="flex min-w-0 items-center gap-2">
        <span
          aria-hidden="true"
          className="grid size-5 shrink-0 place-items-center rounded-md bg-primary-soft text-primary [&_svg]:size-3"
        >
          <Wallet />
        </span>
        <span className="truncate">Personal</span>
      </span>
    ) : item.source === 'group' ? (
      <span className="flex min-w-0 items-center gap-2">
        <span
          aria-hidden="true"
          className="grid size-5 shrink-0 place-items-center rounded-md [&_svg]:size-3"
          style={labelTint(groupColor(item.where?.id ?? ''))}
        >
          <Users />
        </span>
        <span className="truncate">{item.where?.name}</span>
      </span>
    ) : (
      <span className="flex min-w-0 items-center gap-2">
        <PersonAvatar name={item.where?.name ?? ''} size="sm" className="size-5" />
        <span className="truncate">{item.where?.name}</span>
      </span>
    )
  const whereText = item.source === 'personal' ? 'Personal' : (item.where?.name ?? '')

  return (
    <ExpenseRow
      icon={<CategoryIcon category={item.category} customCategory={item.customCategory} />}
      title={item.description}
      pending={isPending(item.id)}
      tags={item.tags}
      paymentMethod={item.paymentMethod}
      href={whereHref(item)}
      receipt={item.hasReceipt && <ReceiptLink source={item.source} expenseId={item.id} />}
      subtitle={categoryName(item)}
      date={item.date}
      cells={[
        { value: where, folded: whereText },
        { value: item.paidBy, folded: `${item.paidBy} paid` },
      ]}
      amount={
        <>
          <span>{formatMoney(item.amountCents, item.currency)}</span>
          {item.shareCents !== item.amountCents && (
            <YourShare cents={formatMoney(item.shareCents, item.currency)} />
          )}
        </>
      }
      actions={<OpenActions name={item.description} href={whereHref(item)} where={whereText} />}
    />
  )
}

/**
 * The row's "⋯" menu, in the same column as on the other expense pages.
 * An expense is changed where it lives, so the menu goes there.
 */
function OpenActions({ name, href, where }: { name: string; href: string; where: string }) {
  const router = useAppRouter()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon-sm" aria-label={`Options for ${name}`} title="Options" />}
      >
        <Ellipsis />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuItem onClick={() => router.push(href)}>
          <ArrowUpRight />
          Open in {where}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

