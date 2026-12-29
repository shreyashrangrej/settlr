'use client'

import { Fragment, useState } from 'react'
import { convexQuery, useConvexMutation } from '@convex-dev/react-query'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { MessageSquare, Receipt } from 'lucide-react'

import { CategoryIcon, categoryName } from '#/components/category'
import { ExpenseDialog } from '#/components/expense-dialog'
import { ExpenseFilters, useListSearch } from '#/components/expense-filters'
import {
  ExpenseRow,
  ExpenseSection,
  ExpenseTable,
  RowActions,
  SettledDivider,
  SettledHistory,
  YourShare,
  settledBreak,
} from '#/components/expense-list'
import { CommentsDialog } from '#/components/comments'
import { UNDO_DESCRIPTION, useDeleteWithUndo } from '#/components/undo'
import { DropdownMenuItem } from '#/components/ui/dropdown-menu'
import { ReceiptLink } from '#/components/receipts'
import { TableSkeleton } from '#/components/skeletons'
import { useGroup } from '#/components/use-group'
import { formatMoney, memberName } from '@settlr/shared/format'
import {
  LIST_STEP,
  expenseSearchDefaults,
  expenseSearchSchema,
  isFiltered,
  type ExpenseSearch,
} from '@settlr/shared/schemas'
import type { Group, GroupExpense } from '#/lib/types'
import { api } from '@settlr/backend/convex/_generated/api'
import { isPending } from '@settlr/backend/optimistic'


/**
 * A group's expenses. Filters, sorting and the list length (`search`) live
 * in the URL, so a filtered view is shareable and renders on the server.
 */
export function ExpensesView({
  groupId,
  search: initialSearch,
}: {
  groupId: string
  search: ExpenseSearch
}) {
  const group = useGroup()
  const { search, hrefFor, update, replace, clearHref, clear } = useListSearch(
    `/groups/${groupId}`,
    initialSearch,
    expenseSearchDefaults,
    expenseSearchSchema,
  )
  const { data: page } = useQuery({
    ...convexQuery(api.groups.expenses, { groupId, ...search }),
    placeholderData: keepPreviousData,
  })
  const [commentTarget, setCommentTarget] = useState<{
    id: GroupExpense['id']
    title: string
  } | null>(null)
  if (!group) return null
  if (!page) return <TableSkeleton filters />

  const filtered = isFiltered(search)
  const moreHref = hrefFor({ ...search, limit: search.limit + LIST_STEP })
  // Settled history: every expense up to the last time nobody owed
  // anything, folded away until you open it.
  const { settledThrough } = page
  const showSettled = search.settled === 'show'
  const breakAt = showSettled ? settledBreak(page.items) : null
  const payers = group.members.map((m) => ({
    value: m.id,
    label: m.id === group.meMemberId ? 'You paid' : `${m.name} paid`,
  }))

  return (
    <>
      <ExpenseSection
        filters={
          group.expenseCount > 0 && (
            <ExpenseFilters value={search} onChange={update} payers={payers} />
          )
        }
        empty={
          page.items.length === 0 &&
          !settledThrough &&
          (filtered
            ? {
                icon: <Receipt />,
                title: 'No matches',
                description: 'No expenses match these filters.',
                clearHref,
                onClear: clear,
              }
            : {
                icon: <Receipt />,
                title: 'No expenses yet',
                description: 'Add the first expense to start splitting.',
              })
        }
        more={page.hasMore && moreHref}
        onMore={() => replace(moreHref)}
      >
        {page.items.length > 0 && (
          <ExpenseTable columns={['Paid by', 'Split']}>
            {page.items.map((expense, i) => (
              <Fragment key={expense.id}>
                {i === breakAt && settledThrough && <SettledDivider through={settledThrough} />}
                <GroupExpenseRow
                  group={group}
                  expense={expense}
                  onOpenComments={() =>
                    setCommentTarget({ id: expense.id, title: expense.description })
                  }
                />
              </Fragment>
            ))}
          </ExpenseTable>
        )}
        {settledThrough && (
          <SettledHistory
            through={settledThrough}
            shown={showSettled}
            alone={page.items.length === 0}
            onToggle={() => replace(hrefFor({ ...search, settled: showSettled ? 'hide' : 'show' }))}
          />
        )}
      </ExpenseSection>
      {commentTarget && (
        <CommentsDialog
          expenseId={commentTarget.id}
          title={commentTarget.title}
          open={true}
          onOpenChange={(open) => {
            if (!open) setCommentTarget(null)
          }}
        />
      )}
    </>
  )
}

function GroupExpenseRow({
  group,
  expense,
  onOpenComments,
}: {
  group: Group
  expense: GroupExpense
  onOpenComments: () => void
}) {
  const removeExpense = useDeleteWithUndo(useConvexMutation(api.groups.removeExpense))
  const splitCount = expense.splitAmong.length
  const payer =
    expense.paidBy === group.meMemberId ? 'You' : memberName(group.members, expense.paidBy)
  const who = splitCount === group.members.length ? 'Everyone' : `${splitCount} people`
  const split =
    expense.splitMode === 'equal'
      ? who
      : `${who}, ${SPLIT_LABEL[expense.splitMode]}`
  const share = expense.owed[group.meMemberId] ?? null

  return (
    <ExpenseRow
      icon={<CategoryIcon category={expense.category} customCategory={expense.customCategory} />}
      title={expense.description}
      pending={isPending(expense.id)}
      receipt={expense.receiptId && <ReceiptLink source="group" expenseId={expense.id} />}
      tags={expense.tags}
      paymentMethod={expense.paymentMethod}
      subtitle={
        <>
          {categoryName(expense)}
          {expense.original &&
            ` · ${formatMoney(expense.original.amountCents, expense.original.currency)} paid`}
          {expense.recurring && ' · Repeats'}
        </>
      }
      date={expense.date}
      cells={[{ value: payer, folded: `${payer} paid` }, split]}
      amount={
        <>
          <span>{formatMoney(expense.amountCents, group.currency)}</span>
          {share !== null && share !== expense.amountCents && (
            <YourShare cents={formatMoney(share, group.currency)} />
          )}
        </>
      }
      actions={
        <RowActions
          name={expense.description}
          edit={{
            dialog: (state) => (
              <ExpenseDialog target={{ kind: 'group', group, expense }} {...state} />
            ),
          }}
          deleteDescription={UNDO_DESCRIPTION}
          onDelete={() => removeExpense({ expenseId: expense.id })}
          items={
            <DropdownMenuItem onClick={onOpenComments}>
              <MessageSquare />
              Comments
            </DropdownMenuItem>
          }
        />
      }
    />
  )
}

const SPLIT_LABEL = {
  exact: 'by amount',
  percent: 'by %',
  shares: 'by shares',
  items: 'by item',
} as const
