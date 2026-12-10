'use client'

import { convexQuery } from '@convex-dev/react-query'
import { useSuspenseQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { PiggyBank, Plus, Wallet } from 'lucide-react'

import { ExpenseFilters, useListSearch } from '#/components/expense-filters'
import { ExpenseSection, ExpenseTable } from '#/components/expense-list'
import { ExpensePage, PageIcon } from '#/components/expense-page'
import { ExpenseDialog } from '#/components/expense-dialog'
import { MonthNav } from '#/components/month-nav'
import { PageHeader } from '#/components/page-header'
import {
  ByCategory,
  MonthStats,
  PersonalExpenseRow,
  filterExpenses,
} from '#/components/personal-expenses'
import { Button, buttonVariants } from '#/components/ui/button'
import { formatMonth } from '@settlr/shared/format'
import {
  personalSearchDefaults,
  personalSearchSchema,
  type PersonalSearch,
} from '@settlr/shared/schemas'
import { cn } from '#/lib/utils'
import { api } from '@settlr/backend/convex/_generated/api'

/**
 * Your own spending for `month`. `thisMonth` comes from the server, so the
 * server and client render the same month. `search` has the list's filters,
 * which apply to the month's expenses (all loaded, for the totals).
 */
export function PersonalView({
  month,
  thisMonth,
  search: initialSearch,
}: {
  month: string
  thisMonth: string
  search: PersonalSearch
}) {
  const { data } = useSuspenseQuery(convexQuery(api.personal.month, { month }))
  const { search, update, clearHref, clear } = useListSearch(
    '/personal',
    initialSearch,
    personalSearchDefaults,
    personalSearchSchema,
  )
  const items = filterExpenses(data.items, search)

  return (
    <>
      <PageHeader
        media={
          <PageIcon>
            <Wallet />
          </PageIcon>
        }
        title="Personal expenses"
        description="Spending that’s just yours, not split with anyone."
        actions={
          <>
            <MonthNav to="/personal" month={month} thisMonth={thisMonth} />
            <Link
              href={month === thisMonth ? '/budget' : `/budget?month=${month}`}
              className={cn(buttonVariants({ variant: 'outline' }), 'no-underline')}
            >
              <PiggyBank />
              Monthly budget
            </Link>
            <ExpenseDialog target={{ kind: 'personal', month }} trigger={<Button />}>
              <Plus />
              Add expense
            </ExpenseDialog>
          </>
        }
      />

      <ExpensePage stats={<MonthStats data={data} />} aside={<ByCategory data={data} description="Your personal spending this month." />}>
        <ExpenseSection
          filters={
            data.items.length > 0 && <ExpenseFilters value={search} onChange={update} />
          }
          empty={
            items.length === 0 &&
            (data.items.length > 0
              ? {
                  icon: <Wallet />,
                  title: 'No matches',
                  description: `No expenses in ${formatMonth(month)} match these filters.`,
                  clearHref,
                  onClear: clear,
                }
              : {
                  icon: <Wallet />,
                  title: `No expenses in ${formatMonth(month)}`,
                  description: 'Log what you spend to see where it goes.',
                })
          }
          note={data.truncated && `Showing the first ${data.items.length} expenses of this month.`}
        >
          <ExpenseTable columns={['Paid by', 'Split']}>
            {items.map((expense) => (
              <PersonalExpenseRow key={expense.id} expense={expense} />
            ))}
          </ExpenseTable>
        </ExpenseSection>
      </ExpensePage>
    </>
  )
}
