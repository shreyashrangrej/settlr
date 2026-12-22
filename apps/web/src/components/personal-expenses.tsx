'use client'

import { useConvexMutation } from '@convex-dev/react-query'
import Link from 'next/link'
import { Receipt, Tag, TrendingUp, Wallet } from 'lucide-react'

import { CategoryIcon, categoryName, categoryStyle } from '#/components/category'
import { ExpenseRow, RowActions } from '#/components/expense-list'
import { ExpenseDialog, type PersonalExpense } from '#/components/expense-dialog'
import { ReceiptLink } from '#/components/receipts'
import { StatCard, StatGrid } from '#/components/stat-card'
import { useDeleteWithUndo } from '#/components/undo'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '#/components/ui/card'
import { Progress, ProgressLabel, ProgressValue } from '#/components/ui/progress'
import { formatMoney, formatMonth } from '@settlr/shared/format'
import { isFiltered, type ExpenseFilter } from '@settlr/shared/schemas'
import type { PersonalMonth } from '#/lib/types'
import { api } from '@settlr/backend/convex/_generated/api'
import { isPending } from '@settlr/backend/optimistic'

// Personal expenses as the Personal page and each family member's page
// (`/family/[memberId]`) show them: the month's stats, by category, and
// the rows.

/** What `personal.month` and `family.member` both return. */
type Summary = Pick<PersonalMonth, 'month' | 'items' | 'totals' | 'byCategory'>

export function MonthStats({ data }: { data: Summary }) {
  // Averages and the top category are for the main currency (the one with
  // the most spent); other currencies still count in the total.
  const main = data.totals[0]
  const inMain = main ? data.items.filter((e) => e.currency === main.currency) : []
  const top = main ? data.byCategory.find((row) => row.currency === main.currency) : undefined
  const largest = inMain.reduce<(typeof inMain)[number] | undefined>(
    (max, e) => (!max || e.amountCents > max.amountCents ? e : max),
    undefined,
  )

  return (
    <StatGrid>
      <StatCard
        label={`Spent in ${formatMonth(data.month)}`}
        icon={<Wallet />}
        value={data.totals.map((t) => formatMoney(t.cents, t.currency)).join(' + ')}
      />
      <StatCard
        label="Expenses"
        icon={<Receipt />}
        value={data.items.length || ''}
        hint={main && `Avg ${formatMoney(Math.round(main.cents / inMain.length), main.currency)}`}
      />
      <StatCard
        label="Top category"
        icon={<Tag />}
        value={top ? categoryName(top) : ''}
        hint={top && formatMoney(top.cents, top.currency)}
      />
      <StatCard
        label="Largest expense"
        icon={<TrendingUp />}
        value={largest ? formatMoney(largest.amountCents, largest.currency) : ''}
        hint={largest?.description}
      />
    </StatGrid>
  )
}

export function ByCategory({ data, description }: { data: Summary; description: string }) {
  const max = Math.max(...data.byCategory.map((r) => r.cents), 1)
  return (
    <Card>
      <CardHeader>
        <CardTitle>By category</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        {data.byCategory.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing to show yet.</p>
        ) : (
          data.byCategory.map((row) => (
            <Progress
              key={`${row.currency}:${row.category}`}
              value={(row.cents / max) * 100}
              style={{ '--progress': categoryStyle(row).color } as React.CSSProperties}
            >
              <ProgressLabel className="text-sm">{categoryName(row)}</ProgressLabel>
              <ProgressValue className="ml-auto text-sm font-medium tabular-nums">
                {() => formatMoney(row.cents, row.currency)}
              </ProgressValue>
            </Progress>
          ))
        )}
      </CardContent>
    </Card>
  )
}


/** The month's expenses that match `filter`, in its order. */
export function filterExpenses(items: Array<PersonalExpense>, filter: ExpenseFilter) {
  if (!isFiltered(filter) && filter.sort === 'date' && filter.order === 'desc') return items
  const q = filter.q.toLowerCase()
  const dir = filter.order === 'asc' ? 1 : -1
  return items
    .filter(
      (e) =>
        (filter.category === 'all' || e.category === filter.category) &&
        (!q || e.description.toLowerCase().includes(q)),
    )
    .sort((a, b) =>
      filter.sort === 'amount'
        ? (a.amountCents - b.amountCents) * dir
        : a.date.localeCompare(b.date) * dir,
    )
}

/** A personal expense in a list: yours, or for one of your family members. */
export function PersonalExpenseRow({ expense }: { expense: PersonalExpense }) {
  const removeExpense = useDeleteWithUndo(useConvexMutation(api.personal.remove))

  return (
    <ExpenseRow
      icon={<CategoryIcon category={expense.category} customCategory={expense.customCategory} />}
      title={expense.description}
      pending={isPending(expense.id)}
      tags={expense.tags}
      paymentMethod={expense.paymentMethod}
      receipt={expense.receiptId && <ReceiptLink source="personal" expenseId={expense.id} />}
      subtitle={`${categoryName(expense)}${expense.familyMember ? ` · For ${expense.familyMember.name}` : ''}${expense.recurring ? ' · Repeats' : ''}`}
      date={expense.date}
      // The same columns as every expense list; it's always yours, so
      // nothing folds into the second line on narrow screens.
      cells={[
        { value: 'You', folded: null },
        {
          value: expense.familyMember ? (
            <Link href={`/family/${expense.familyMember.id}`}>For {expense.familyMember.name}</Link>
          ) : (
            'Just you'
          ),
          folded: null,
        },
      ]}
      amount={formatMoney(expense.amountCents, expense.currency)}
      actions={
        <RowActions
          name={expense.description}
          edit={{
            dialog: (state) => <ExpenseDialog target={{ kind: 'personal', expense }} {...state} />,
          }}
          deleteDescription="You can restore it from Trash for 30 days."
          onDelete={() => removeExpense({ expenseId: expense.id })}
        />
      }
    />
  )
}
