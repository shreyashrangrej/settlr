'use client'

import { useState } from 'react'
import { convexQuery } from '@convex-dev/react-query'
import { useQuery } from '@tanstack/react-query'
import dynamic from 'next/dynamic'

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '#/components/ui/dialog'
import { Spinner } from '#/components/ui/spinner'
import type { CustomCategory } from '@settlr/shared/schemas'
import { api } from '@settlr/backend/convex/_generated/api'

const LazyCategoriesManager = dynamic(
  () => import('./categories-manager').then((m) => m.CategoriesManager),
  {
    ssr: false,
    loading: () => (
      <div className="grid place-items-center py-6">
        <Spinner />
      </div>
    ),
  },
)

/** Your own categories, live (empty until they load). */
export function useCustomCategories(): Array<CustomCategory> {
  return useQuery(convexQuery(api.categories.list, {})).data ?? []
}

/**
 * "Your categories": the ones you made, to add to, rename, recolour or
 * delete. Opened by `trigger` (a Base UI `render` element), or controlled
 * with `open`/`onOpenChange`. The manager (and its icon picker) loads only
 * when opened.
 */
export function CategoriesDialog({
  trigger,
  children,
  open: controlledOpen,
  onOpenChange,
}: {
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
      <DialogContent className="sm:max-w-110">
        <DialogHeader>
          <DialogTitle>Your categories</DialogTitle>
          <DialogDescription>
            Add your own on top of the built-in ones. Renaming one updates its expenses;
            deleting one moves them to Other.
          </DialogDescription>
        </DialogHeader>
        {/* It can open from inside the Add expense form, and React sends
            events up through portals: keep this dialog's submits and
            Enter presses from saving that expense too. */}
        <div
          className="contents"
          onSubmit={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.stopPropagation()
          }}
        >
          {open && <LazyCategoriesManager />}
        </div>
      </DialogContent>
    </Dialog>
  )
}
