'use client'

import { startTransition, useState } from 'react'
import { convexQuery, useConvexMutation } from '@convex-dev/react-query'
import { useSuspenseQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { ArrowRight, Landmark, Plus, Smartphone, Trash2, Wallet } from 'lucide-react'

import { BankBalance, EditBank, type BankValue } from '#/components/bank-accounts'
import { CategoryIcon, categoryName } from '#/components/category'
import { ConfirmAction } from '#/components/confirm-action'
import { ExpenseDialog } from '#/components/expense-dialog'
import { ExpenseRow, ExpenseSection, ExpenseTable } from '#/components/expense-list'
import { ExpensePage, PageIcon } from '#/components/expense-page'
import { useAction } from '#/components/ledger'
import { useAppRouter } from '#/components/navigation-progress'
import { accountLabel } from '#/components/payment-method'
import { PageHeader } from '#/components/page-header'
import { StatCard, StatGrid } from '#/components/stat-card'
import { Button } from '#/components/ui/button'
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '#/components/ui/empty'
import { formatDate, formatMoney } from '@settlr/shared/format'
import { LIST_STEP } from '@settlr/shared/schemas'
import type { FunctionReturnType } from 'convex/server'
import type { Id } from '@settlr/backend/convex/_generated/dataModel'
import { api } from '@settlr/backend/convex/_generated/api'

type Item = NonNullable<FunctionReturnType<typeof api.banks.activity>>['items'][number]

/** One bank account: what's in it, and what you paid from it. */
export function BankView({ bankId }: { bankId: string }) {
  const [limit, setLimit] = useState<number>(LIST_STEP)
  const { data } = useSuspenseQuery(convexQuery(api.banks.activity, { bankId, limit }))
  // Removed while open (here or in another tab).
  if (!data) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>This bank account was removed</EmptyTitle>
          <EmptyDescription>
            <Link href="/banks">Back to bank accounts</Link>
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  const { bank, items } = data
  const latest = items[0]

  return (
    <>
      <PageHeader
        back={{ fallback: '/banks', label: 'Back to bank accounts' }}
        media={
          <PageIcon>
            <Landmark />
          </PageIcon>
        }
        title={accountLabel(bank)}
        description="What you pay by UPI from this account comes off its balance."
        actions={
          <>
            <EditBank bank={bank} />
            <ExpenseDialog
              target={{ kind: 'personal', bankAccountId: bank.id, currency: bank.currency }}
              trigger={<Button />}
            >
              <Plus />
              Add expense
            </ExpenseDialog>
          </>
        }
      />

      <ExpensePage
        stats={
          <StatGrid>
            <StatCard
              label="Balance"
              icon={<Wallet />}
              value={<BankBalance cents={bank.balanceCents} currency={bank.currency} />}
              hint={bank.balanceCents < 0 && 'Overdrawn'}
            />
            <StatCard
              label="Last paid"
              icon={<Smartphone />}
              value={latest ? formatMoney(latest.cents, bank.currency) : ''}
              hint={latest && `${latest.description}, ${formatDate(latest.date)}`}
            />
          </StatGrid>
        }
        aside={<RemoveBank bank={bank} />}
      >
        <ExpenseSection
          title="Paid from this account"
          empty={
            items.length === 0 && {
              icon: <Landmark />,
              title: 'Nothing paid from it yet',
              description: `Pick ${bank.name} under “Paid with” when you add an expense or settle up, and it shows here.`,
            }
          }
        >
          <ExpenseTable columns={['Where', 'Type']} actions={false}>
            {items.map((item) => (
              <PaidRow key={item.key} item={item} bank={bank} />
            ))}
          </ExpenseTable>
        </ExpenseSection>
        {data.hasMore && (
          <Button
            variant="outline"
            className="justify-self-center"
            // A transition, so the list stays on screen while more loads.
            onClick={() => startTransition(() => setLimit((n) => n + LIST_STEP))}
          >
            Show more
          </Button>
        )}
      </ExpensePage>
    </>
  )
}

function PaidRow({ item, bank }: { item: Item; bank: BankValue }) {
  const href =
    item.source === 'personal'
      ? `/personal?month=${item.date.slice(0, 7)}`
      : `/${item.source}s/${item.where?.id}`
  return (
    <ExpenseRow
      icon={
        item.category ? (
          <CategoryIcon category={item.category} customCategory={item.customCategory} />
        ) : (
          <span
            aria-hidden="true"
            className="grid size-7 shrink-0 place-items-center rounded-md bg-tile text-muted-foreground [&_svg]:size-3.5"
          >
            <ArrowRight />
          </span>
        )
      }
      title={item.description}
      href={href}
      subtitle={
        item.category
          ? categoryName({ category: item.category, customCategory: item.customCategory })
          : 'Settle-up payment'
      }
      date={item.date}
      cells={[item.where?.name ?? 'Personal', { value: item.category ? 'Expense' : 'Payment', folded: null }]}
      amount={<span>−{formatMoney(item.cents, bank.currency)}</span>}
    />
  )
}

function RemoveBank({ bank }: { bank: BankValue }) {
  const remove = useConvexMutation(api.banks.remove)
  const router = useAppRouter()
  const { run } = useAction(remove, { success: `${bank.name} removed`, toastErrors: true })
  return (
    <ConfirmAction
      title={`Remove ${bank.name}?`}
      description="What you paid from it stays, still marked as paid by UPI; it just isn’t linked to this account any more."
      confirmLabel="Remove"
      onConfirm={async () => {
        if (!(await run({ bankId: bank.id as Id<'bankAccounts'> }))) return false
        router.push('/banks')
        return true
      }}
      trigger={
        <Button
          variant="ghost"
          size="sm"
          className="justify-self-start text-muted-foreground hover:text-destructive"
        >
          <Trash2 />
          Remove bank account
        </Button>
      }
    />
  )
}
