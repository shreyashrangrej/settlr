'use client'

import { useEffect, useRef, useState } from 'react'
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

type ExpenseFormProps = {
  target: ExpenseTarget
  onDone: () => void
  /** A new expense passed the form's own checks and is being saved. */
  onSaving: () => void
  /** What the server said to that: saved, or refused. */
  onAnswer: (saved: boolean) => void
}

let loadedForm: React.ComponentType<ExpenseFormProps> | undefined

/**
 * Loads the form ahead of the first click. A component that's already here
 * also opens without React's wait for lazy ones, which is most of the delay.
 */
export async function preloadExpenseForm() {
  loadedForm ??= (await import('./expense-dialog-form')).ExpenseForm
  return loadedForm
}

const LazyExpenseForm = dynamic(preloadExpenseForm, {
  ssr: false,
  loading: () => (
    <div className="grid min-h-72 place-items-center p-8">
      <Spinner />
    </div>
  ),
})

function ExpenseFormBody(props: ExpenseFormProps) {
  // Picked once: switching later would start the form over.
  const [Form] = useState(() => loadedForm ?? LazyExpenseForm)
  return <Form {...props} />
}

/**
 * Adding or editing an expense, anywhere: Gr8r Studio's task modal.
 * The heavy form body (split math, receipt scanning, tags, date picker,
 * custom categories) is its own chunk, loaded once the page is idle.
 *
 * A new expense is on the page the moment you add it
 * (`@settlr/backend/optimistic`), so the dialog closes without waiting for
 * the server. The form stays mounted out of sight until the answer: if it's
 * refused, it comes back with everything you typed and the reason.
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

  // What the form is kept for: it's being saved out of sight, or it was
  // refused and is back on screen. `round` is which form it is: opening the
  // dialog again before the last one is saved starts a new one, and the old
  // one's answer no longer touches the dialog.
  const [kept, setKept] = useState<'saving' | 'refused' | null>(null)
  const [round, setRound] = useState(0)
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open && kept === 'saving') {
      setKept(null)
      setRound(round + 1)
    } else if (!open && kept === 'refused') setKept(null)
  }
  const latestRound = useRef(round)
  useEffect(() => {
    latestRound.current = round
  }, [round])

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {trigger && (
        <DialogTrigger render={trigger} onPointerEnter={() => void preloadExpenseForm()}>
          {children}
        </DialogTrigger>
      )}
      {/* Gr8r's modal: 560px, header / scrolling body / footer, so the
          buttons stay in view on a long group. */}
      <DialogContent
        // Also while a refused form comes back: Base UI only counts the
        // dialog as mounted a render after it opens, which would drop it.
        keepMounted={kept !== null}
        className="flex flex-col gap-0 overflow-hidden p-0 sm:max-w-140"
      >
        {(open || kept === 'saving') && (
          <ExpenseFormBody
            key={round}
            target={target}
            onDone={() => setOpen(false)}
            onSaving={() => {
              setKept('saving')
              setOpen(false)
            }}
            onAnswer={(saved) => {
              if (latestRound.current !== round) return
              setKept(saved ? null : 'refused')
              if (!saved) setOpen(true)
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
