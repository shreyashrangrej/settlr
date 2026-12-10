'use client'

import { convexQuery, useConvexMutation } from '@convex-dev/react-query'
import { useSuspenseQuery } from '@tanstack/react-query'
import { Plus, Trash2, Wallet } from 'lucide-react'

import { ConfirmAction } from '#/components/confirm-action'
import { ExpenseDialog } from '#/components/expense-dialog'
import { ExpenseFilters, useListSearch } from '#/components/expense-filters'
import { ExpenseSection, ExpenseTable } from '#/components/expense-list'
import { ExpensePage } from '#/components/expense-page'
import { EditFamilyMember, type FamilyMember } from '#/components/family'
import { PersonAvatar, useAction } from '#/components/ledger'
import { MonthNav } from '#/components/month-nav'
import { useAppRouter } from '#/components/navigation-progress'
import { PageHeader } from '#/components/page-header'
import {
  ByCategory,
  MonthStats,
  PersonalExpenseRow,
  filterExpenses,
} from '#/components/personal-expenses'
import { Button } from '#/components/ui/button'
import { formatMonth } from '@settlr/shared/format'
import {
  FAMILY_RELATION_LABELS,
  personalSearchDefaults,
  personalSearchSchema,
  type PersonalSearch,
} from '@settlr/shared/schemas'
import type { Id } from '@settlr/backend/convex/_generated/dataModel'
import { api } from '@settlr/backend/convex/_generated/api'

/**
 * One family member: what you spent on them in `month`, shaped like the
 * Personal page (these are personal expenses tagged with them).
 */
export function FamilyMemberView({
  memberId,
  month,
  thisMonth,
  search: initialSearch,
}: {
  memberId: string
  month: string
  thisMonth: string
  search: PersonalSearch
}) {
  const { data } = useSuspenseQuery(convexQuery(api.family.member, { memberId, month }))
  const path = `/family/${memberId}` as const
  const { search, update, clearHref, clear } = useListSearch(
    path,
    initialSearch,
    personalSearchDefaults,
    personalSearchSchema,
  )
  // Removed (in another tab): the page goes back to the list.
  if (!data) return null
  const { member } = data
  const items = filterExpenses(data.items, search)

  return (
    <>
      <PageHeader
        back={{ fallback: '/family', label: 'Back to family' }}
        media={<PersonAvatar name={member.name} size="lg" />}
        title={member.name}
        description={`${FAMILY_RELATION_LABELS[member.relation]} · What you spend on ${member.name}, not split`}
        actions={
          <>
            <MonthNav to={path} month={month} thisMonth={thisMonth} />
            <EditFamilyMember member={member} />
            <ExpenseDialog
              target={{ kind: 'personal', month, familyMember: member }}
              trigger={<Button />}
            >
              <Plus />
              Add expense
            </ExpenseDialog>
          </>
        }
      />

      <ExpensePage
        stats={<MonthStats data={data} />}
        aside={
          <div className="grid gap-4">
            <ByCategory data={data} description={`What you spent on ${member.name} this month.`} />
            <RemoveMember member={member} />
          </div>
        }
      >
        <ExpenseSection
          filters={data.items.length > 0 && <ExpenseFilters value={search} onChange={update} />}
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
                  title: `Nothing for ${member.name} in ${formatMonth(month)}`,
                  description: `Add what you pay for ${member.name} to see where it goes.`,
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

function RemoveMember({ member }: { member: FamilyMember }) {
  const remove = useConvexMutation(api.family.remove)
  const router = useAppRouter()
  const { run } = useAction(remove, { success: `${member.name} removed`, toastErrors: true })
  return (
    <ConfirmAction
      title={`Remove ${member.name}?`}
      description={`Their expenses stay, as your own personal expenses. Only the “for ${member.name}” tag goes.`}
      confirmLabel="Remove"
      onConfirm={async () => {
        if (!(await run({ memberId: member.id as Id<'familyMembers'> }))) return false
        router.push('/family')
        return true
      }}
      trigger={
        <Button
          variant="ghost"
          size="sm"
          className="justify-self-start text-muted-foreground hover:text-destructive"
        >
          <Trash2 />
          Remove {member.name}
        </Button>
      }
    />
  )
}
