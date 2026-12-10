'use client'

import { useState } from 'react'
import dynamic from 'next/dynamic'

import { Dialog, DialogContent, DialogTrigger } from '#/components/ui/dialog'
import { Spinner } from '#/components/ui/spinner'
import {
  useFriendCurrency,
  type ExpenseTarget,
  type FriendExpense,
  type PersonalExpense,
} from './expense-dialog-shared'

export { useFriendCurrency, type ExpenseTarget, type FriendExpense, type PersonalExpense }

const LazyExpenseForm = dynamic(
  () => import('./expense-dialog-form').then((m) => m.ExpenseForm),
  {
    ssr: false,
    loading: () => (
      <div className="grid min-h-72 place-items-center p-8">
        <Spinner />
      </div>
    ),
  },
)

/**
 * Adding or editing an expense, anywhere: Gr8r Studio's task modal.
 * The heavy form body (split math, receipt scanning, tags, date picker,
 * custom categories) is dynamically loaded on first open so list pages don't
 * parse or hydrate it upfront.
 */
export function ExpenseDialog({
  target,
  trigger,
  children,
  open: controlledOpen,
  onOpenChange,
}: {
  target: ExpenseTarget
  trigger?: React.ReactElement
  children?: React.ReactNode
  open?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const [ownOpen, setOwnOpen] = useState(false)
  const controlled = controlledOpen !== undefined
  const open = controlled ? controlledOpen : ownOpen
  const setOpen = (next: boolean) => (controlled ? onOpenChange?.(next) : setOwnOpen(next))

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {trigger && <DialogTrigger render={trigger}>{children}</DialogTrigger>}
      {/* Gr8r's modal: 560px, header / scrolling body / footer, so the
          buttons stay in view on a long group. */}
      <DialogContent className="flex flex-col gap-0 overflow-hidden p-0 sm:max-w-140">
        {open && <LazyExpenseForm target={target} onDone={() => setOpen(false)} />}
      </DialogContent>
    </Dialog>
  )
}
