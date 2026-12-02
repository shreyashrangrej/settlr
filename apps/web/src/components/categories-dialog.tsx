'use client'

import { useState } from 'react'
import { convexQuery, useConvexMutation } from '@convex-dev/react-query'
import { useQuery } from '@tanstack/react-query'
import { Pencil, Plus, Trash2 } from 'lucide-react'

import { CUSTOM_ICONS, CategoryIcon, labelTint } from '#/components/category'
import { ConfirmAction } from '#/components/confirm-action'
import { useAction } from '#/components/ledger'
import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '#/components/ui/dialog'
import { FieldError } from '#/components/ui/field'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import { cn } from '#/lib/utils'
import {
  CATEGORY_HUES,
  CATEGORY_ICONS,
  CATEGORY_NAME_MAX,
  customCategoryForm,
  type CategoryHue,
  type CategoryIcon as CategoryIconName,
  type CustomCategory,
} from '@settlr/shared/schemas'
import type { Id } from '@settlr/backend/convex/_generated/dataModel'
import { api } from '@settlr/backend/convex/_generated/api'

/** Your own categories, live (empty until they load). */
export function useCustomCategories(): Array<CustomCategory> {
  return useQuery(convexQuery(api.categories.list, {})).data ?? []
}

/**
 * "Your categories": the ones you made, to add to, rename, recolour or
 * delete. Opened by `trigger` (a Base UI `render` element), or controlled
 * with `open`/`onOpenChange`.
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
          {open && <CategoriesManager />}
        </div>
      </DialogContent>
    </Dialog>
  )
}

function CategoriesManager() {
  const categories = useCustomCategories()
  // The category being edited, 'new' for the add form, or null for neither.
  const [editing, setEditing] = useState<string | null>(null)
  const remove = useAction(useConvexMutation(api.categories.remove), {
    success: 'Category deleted',
    toastErrors: true,
  })

  return (
    <div className="grid min-w-0 gap-3">
      {categories.length > 0 && (
        <ul className="grid gap-1" aria-label="Your categories">
          {categories.map((category) =>
            editing === category.id ? (
              <li key={category.id}>
                <CategoryForm category={category} onDone={() => setEditing(null)} />
              </li>
            ) : (
              <li key={category.id} className="flex items-center gap-2.5 text-sm">
                <CategoryIcon category="other" customCategory={category} />
                <span className="min-w-0 flex-1 truncate font-medium">{category.name}</span>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Edit ${category.name}`}
                  onClick={() => setEditing(category.id)}
                >
                  <Pencil />
                </Button>
                <ConfirmAction
                  trigger={
                    <Button variant="ghost" size="icon-sm" aria-label={`Delete ${category.name}`}>
                      <Trash2 />
                    </Button>
                  }
                  title={`Delete ${category.name}?`}
                  description="Its expenses move to Other, and any budget limit on it goes."
                  onConfirm={async () =>
                    Boolean(await remove.run({ categoryId: category.id as Id<'categories'> }))
                  }
                />
              </li>
            ),
          )}
        </ul>
      )}
      {editing === 'new' ? (
        <CategoryForm onDone={() => setEditing(null)} />
      ) : (
        <Button variant="outline" className="justify-self-start" onClick={() => setEditing('new')}>
          <Plus />
          New category
        </Button>
      )}
    </div>
  )
}

/** Adds a category, or edits `category`. */
function CategoryForm({ category, onDone }: { category?: CustomCategory; onDone: () => void }) {
  const [name, setName] = useState(category?.name ?? '')
  const [icon, setIcon] = useState<CategoryIconName>(
    (CATEGORY_ICONS as ReadonlyArray<string>).includes(category?.icon ?? '')
      ? (category!.icon as CategoryIconName)
      : 'tag',
  )
  const [hue, setHue] = useState<CategoryHue>(
    (CATEGORY_HUES as ReadonlyArray<string>).includes(category?.hue ?? '')
      ? (category!.hue as CategoryHue)
      : 'green',
  )
  const create = useConvexMutation(api.categories.create)
  const update = useConvexMutation(api.categories.update)
  const save = useAction(
    async () => {
      const fields = customCategoryForm.parse({ name, icon, hue })
      if (category) {
        await update({ categoryId: category.id as Id<'categories'>, ...fields })
      } else {
        await create(fields)
      }
    },
    { success: category ? 'Category updated' : 'Category added' },
  )
  const Icon = CUSTOM_ICONS[icon]

  return (
    <form
      className="grid gap-3 rounded-lg border bg-sunken p-3"
      onSubmit={async (event) => {
        event.preventDefault()
        const checked = customCategoryForm.safeParse({ name, icon, hue })
        if (!checked.success) {
          save.setError(checked.error.issues[0]?.message ?? 'Check the form')
          return
        }
        if (await save.run()) onDone()
      }}
    >
      <div className="grid gap-1.5">
        <Label htmlFor="category-name">Name</Label>
        <div className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="grid size-8.5 shrink-0 place-items-center rounded-lg sm:size-7.5 [&_svg]:size-4"
            style={labelTint(`var(--${hue})`)}
          >
            <Icon />
          </span>
          <Input
            id="category-name"
            value={name}
            maxLength={CATEGORY_NAME_MAX}
            placeholder="e.g. Pets"
            autoFocus
            autoComplete="off"
            onChange={(e) => setName(e.target.value)}
          />
        </div>
      </div>
      <fieldset className="grid gap-1.5">
        <legend className="mb-1.5 text-sm font-medium">Icon</legend>
        <div role="radiogroup" aria-label="Icon" className="flex flex-wrap gap-1">
          {CATEGORY_ICONS.map((key) => {
            const Glyph = CUSTOM_ICONS[key]
            return (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={icon === key}
                aria-label={key.replace('-', ' ')}
                onClick={() => setIcon(key)}
                className={cn(
                  'grid size-8 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/6 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none [&_svg]:size-4',
                  icon === key && 'bg-foreground/10 text-foreground',
                )}
              >
                <Glyph />
              </button>
            )
          })}
        </div>
      </fieldset>
      <fieldset className="grid gap-1.5">
        <legend className="mb-1.5 text-sm font-medium">Colour</legend>
        <div role="radiogroup" aria-label="Colour" className="flex flex-wrap gap-1.5">
          {CATEGORY_HUES.map((key) => (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={hue === key}
              aria-label={key}
              onClick={() => setHue(key)}
              className={cn(
                'size-6 rounded-full border-2 border-transparent ring-offset-2 ring-offset-card focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                hue === key && 'ring-2 ring-foreground',
              )}
              style={{ background: `var(--${key})` }}
            />
          ))}
        </div>
      </fieldset>
      {save.error && <FieldError>{save.error}</FieldError>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={save.pending}>
          {category ? 'Save' : 'Add category'}
        </Button>
      </div>
    </form>
  )
}
