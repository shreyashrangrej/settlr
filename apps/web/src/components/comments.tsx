'use client'

import dynamic from 'next/dynamic'

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '#/components/ui/dialog'
import { Spinner } from '#/components/ui/spinner'
import type { Id } from '@settlr/backend/convex/_generated/dataModel'

const LazyCommentsThread = dynamic(
  () => import('./comments-thread').then((m) => m.CommentsThread),
  {
    ssr: false,
    loading: () => (
      <div className="grid place-items-center py-8">
        <Spinner />
      </div>
    ),
  },
)

/**
 * The comment thread on a group expense ("was this the dinner on Friday?"),
 * in a dialog opened from the expense's "⋯" menu. The thread bundle and query
 * load only when opened.
 */
export function CommentsDialog({
  expenseId,
  title,
  open,
  onOpenChange,
}: {
  expenseId: Id<'groupExpenses'>
  title: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex flex-col gap-0 overflow-hidden p-0 sm:max-w-120">
        <header className="grid gap-1 px-4 pt-3.5 pr-12">
          <DialogTitle className="truncate">Comments on “{title}”</DialogTitle>
          <DialogDescription className="text-xs">
            Everyone in the group can read them; the people on it are told.
          </DialogDescription>
        </header>
        {open && <LazyCommentsThread expenseId={expenseId} />}
      </DialogContent>
    </Dialog>
  )
}
