'use client'

import { createContext, use, useMemo, useState } from 'react'
import Link from 'next/link'
import { ChevronDown, ChevronUp, CircleCheck, Ellipsis, Pencil, Trash2 } from 'lucide-react'

import { ConfirmAction } from '#/components/confirm-action'
import { EditDialog } from '#/components/edit-dialog'
import { useAppRouter } from '#/components/navigation-progress'
import { Button, buttonVariants } from '#/components/ui/button'
import { Card, CardHeader, CardTitle } from '#/components/ui/card'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '#/components/ui/empty'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table'
import { formatDate } from '@settlr/shared/format'
import { PaymentMethodTag } from '#/components/payment-method'
import { TagList } from '#/components/tag-input'
import type { PaymentMethod } from '@settlr/shared/schemas'
import { cn } from '#/lib/utils'

// The expense list every section shares (a group's expenses, a friend's
// ledger, personal spending, the dashboard's preview), laid out like Gr8r
// Studio's members table: the filter bar above a card, the table edge to
// edge inside it, and a "show more" link. Rows have the same shape
// everywhere: an icon tile and the description with a faint line under
// it, the date, the section's own columns, the amount and a "⋯" menu with
// Edit and Delete. Columns hidden in narrow tables fold into the faint
// line instead.

/**
 * The table's own width (a container query, not the window's: the same
 * table sits full width on a list page and in a narrow column on the
 * dashboard) from which a column has its own cell. Each step leaves the
 * description about 160px or more beside the fixed-width columns.
 */
type Breakpoint = 'date' | 'third' | 'fourth'

// Whole class names, so Tailwind sees them.
const SHOW: Record<Breakpoint, string> = {
  date: 'hidden @min-[30rem]:table-cell',
  third: 'hidden @min-[40rem]:table-cell',
  fourth: 'hidden @min-[46rem]:table-cell',
}
const FOLD: Record<Breakpoint, string> = {
  date: '@min-[30rem]:hidden',
  third: '@min-[40rem]:hidden',
  fourth: '@min-[46rem]:hidden',
}

type ExpenseColumn = {
  label: string
  /** A fixed width such as `w-32`; the description takes the rest. */
  width: string
  /** Shown from this table width, folded into the faint line below it. */
  from: Breakpoint
}

const DATE_COLUMN: ExpenseColumn = { label: 'Date', width: 'w-28', from: 'date' }

type TableLayout = { columns: Array<ExpenseColumn>; actions: boolean }
const LayoutContext = createContext<TableLayout>({ columns: [], actions: false })

/**
 * An expense list: `filters` above a card holding the rows (an
 * `ExpenseTable`, flush to its edges) or `empty` when there are none.
 * `more` is the "show more" link's href, `note` a line under the card.
 */
export function ExpenseSection({
  title,
  filters,
  empty,
  more,
  onMore,
  note,
  children,
}: {
  title?: React.ReactNode
  filters?: React.ReactNode
  /** Shown instead of `children` when set. */
  empty?: EmptyState | false | null
  more?: string | false | null
  /** Shallow client handler for clicking "Show more" without an RSC round trip. */
  onMore?: () => void
  note?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <>
      <div className="grid gap-3">
        {filters}
        <Card className="gap-0 py-0">
          {title && (
            <CardHeader className="border-b border-divider pt-3 pb-2.5">
              <CardTitle>{title}</CardTitle>
            </CardHeader>
          )}
          {empty ? <ExpenseEmpty {...empty} /> : children}
        </Card>
      </div>
      {more && (
        <Link
          href={more}
          scroll={false}
          onClick={
            onMore
              ? (event) => {
                  if (
                    event.button === 0 &&
                    !event.metaKey &&
                    !event.ctrlKey &&
                    !event.shiftKey &&
                    !event.altKey
                  ) {
                    event.preventDefault()
                    onMore()
                  }
                }
              : undefined
          }
          className={cn(buttonVariants({ variant: 'outline' }), 'justify-self-center no-underline')}
        >
          Show more
        </Link>
      )}
      {note && <p className="text-sm text-muted-foreground">{note}</p>}
    </>
  )
}

export type EmptyState = {
  icon: React.ReactNode
  title: React.ReactNode
  description: React.ReactNode
  /** Where "Clear filters" goes, when it's the filters that emptied the list. */
  clearHref?: string
  /** Shallow client handler for clicking "Clear filters" without an RSC round trip. */
  onClear?: () => void
}

function ExpenseEmpty({ icon, title, description, clearHref, onClear }: EmptyState) {
  return (
    <Empty className="py-12">
      <EmptyHeader>
        <EmptyMedia variant="icon">{icon}</EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
      {clearHref && (
        <EmptyContent>
          <Link
            href={clearHref}
            scroll={false}
            onClick={
              onClear
                ? (event) => {
                    if (
                      event.button === 0 &&
                      !event.metaKey &&
                      !event.ctrlKey &&
                      !event.shiftKey &&
                      !event.altKey
                    ) {
                      event.preventDefault()
                      onClear()
                    }
                  }
                : undefined
            }
            className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'no-underline')}
          >
            Clear filters
          </Link>
        </EmptyContent>
      )}
    </Empty>
  )
}

/**
 * The two middle columns every expense table has, so the columns sit in the
 * same place on every page: the third (who paid, or where it lives) and,
 * in wider tables, the fourth (the split, or who paid).
 */
function middleColumns([third, fourth]: [string, string]): Array<ExpenseColumn> {
  return [
    { label: third, width: 'w-32', from: 'third' },
    { label: fourth, width: 'w-28', from: 'fourth' },
  ]
}

/**
 * The table: Description, Date, the two middle `columns` (their labels),
 * the amount and (with `actions`) a column for the row's "⋯" menu. Every
 * expense list uses the same columns at the same widths. Fixed layout, so
 * long descriptions truncate instead of pushing the amounts around.
 */
export function ExpenseTable({
  columns: labels,
  first = 'Description',
  date = 'Date',
  amount = 'Amount',
  actions = true,
  children,
}: {
  columns: [string, string]
  first?: string
  date?: string
  amount?: string
  actions?: boolean
  children: React.ReactNode
}) {
  const [third, fourth] = labels
  const layout = useMemo(
    () => ({ columns: middleColumns([third, fourth]), actions }),
    [third, fourth, actions],
  )
  return (
    <LayoutContext value={layout}>
      <div className="@container">
        <Table className="table-fixed">
          <TableHeader>
            <TableRow>
              <TableHead>{first}</TableHead>
              {[DATE_COLUMN, ...layout.columns].map((column) => (
                <TableHead key={column.label} className={cn(SHOW[column.from], column.width)}>
                  {column === DATE_COLUMN ? date : column.label}
                </TableHead>
              ))}
              {/* Wide enough from `sm` for "Your share" and a six-figure amount
                  (about 140px of text). */}
              <TableHead className="w-32 text-right sm:w-40">{amount}</TableHead>
              {actions && (
                <TableHead className="w-12">
                  <span className="sr-only">Actions</span>
                </TableHead>
              )}
            </TableRow>
          </TableHeader>
          <TableBody>{children}</TableBody>
        </Table>
      </div>
    </LayoutContext>
  )
}

/** A column's value, or the value and how it reads folded into the muted line. */
export type ExpenseCell = React.ReactNode | { value: React.ReactNode; folded: React.ReactNode }

function isSplitCell(
  cell: ExpenseCell,
): cell is { value: React.ReactNode; folded: React.ReactNode } {
  return typeof cell === 'object' && cell !== null && 'folded' in cell
}

/**
 * One row. `cells` are the values of the table's two middle columns; on
 * screens too narrow for a column, its value is folded into `subtitle`.
 */
export function ExpenseRow({
  icon,
  title,
  href,
  receipt,
  subtitle,
  date,
  cells,
  amount,
  actions,
  tags,
  paymentMethod,
  pending = false,
}: {
  icon: React.ReactNode
  title: string
  /** Just added and still being saved (`isPending`): shown, but not usable yet. */
  pending?: boolean
  /** How it was paid, as a small chip after the title. */
  paymentMethod?: PaymentMethod | null
  /** Shown as small chips after the title. */
  tags?: Array<string>
  /** Makes the title a link, e.g. to where the expense lives. */
  href?: string
  /** A `ReceiptLink`, beside the title. */
  receipt?: React.ReactNode
  subtitle: React.ReactNode
  /** Null for a row without one. */
  date: string | null
  /** The two middle columns' values. */
  cells: [ExpenseCell, ExpenseCell]
  /** The amount; a second line (e.g. a `SignedAmount`) goes under it. */
  amount: React.ReactNode
  actions?: React.ReactNode
}) {
  const layout = use(LayoutContext)
  const folded = [
    { from: DATE_COLUMN.from, value: date && formatDate(date) },
    ...layout.columns.map((column, i) => {
      const cell = cells[i]
      return { from: column.from, value: isSplitCell(cell) ? cell.folded : cell }
    }),
  ]

  return (
    <TableRow
      aria-busy={pending || undefined}
      data-pending={pending || undefined}
      className="data-pending:opacity-60"
    >
      <TableCell className="font-medium">
        <span className="flex items-center gap-2.5">
          {icon}
          {/* `grid-cols-1` (a minmax(0, 1fr) track), not the default auto
              track: that one grows to the title row's full width, so a long
              title ran over the Date column instead of truncating. */}
          <span className="grid min-w-0 grid-cols-1">
            <span className="flex items-center gap-1">
              {href && !pending ? (
                <Link
                  href={href}
                  title={title}
                  className="truncate text-foreground no-underline hover:text-primary"
                >
                  {title}
                </Link>
              ) : (
                <span className="truncate" title={title}>
                  {title}
                </span>
              )}
              {receipt}
              <PaymentMethodTag method={paymentMethod} className="ml-0.5" />
              {tags && tags.length > 0 && <TagList tags={tags} className="ml-1 hidden sm:inline-flex" />}
            </span>
            <span className="truncate text-xs font-normal text-faint">
              {subtitle}
              {folded.map(
                ({ from, value }, i) =>
                  value != null &&
                  value !== '' && (
                    <span key={i} className={FOLD[from]}>
                      {' · '}
                      {value}
                    </span>
                  ),
              )}
            </span>
          </span>
        </span>
      </TableCell>
      <TableCell className={cn(SHOW[DATE_COLUMN.from], 'text-muted-foreground')}>
        {date ? formatDate(date) : '—'}
      </TableCell>
      {layout.columns.map((column, i) => (
        <TableCell
          key={column.label}
          className={cn(SHOW[column.from], 'truncate text-muted-foreground')}
        >
          {isSplitCell(cells[i]) ? cells[i].value : cells[i]}
        </TableCell>
      ))}
      <TableCell className="text-right">
        <span className="grid justify-items-end font-medium tabular-nums [&>*]:max-w-full [&>*]:truncate">
          {amount}
        </span>
      </TableCell>
      {layout.actions && (
        <TableCell className="pl-0">
          <span className="flex justify-end">{!pending && actions}</span>
        </TableCell>
      )}
    </TableRow>
  )
}

/**
 * The amount cell's second line on shared expenses: what it cost you. Rows
 * leave it out when the share is the whole amount.
 */
export function YourShare({ cents }: { cents: string }) {
  // "Share" on phones, where the amount column stays narrow so the
  // description keeps its room; "Your share" from `sm`, where the column
  // is wide enough for it (see the Amount column in `ExpenseTable`).
  return (
    <span className="text-xs font-normal text-faint" title={`Your share ${cents}`}>
      <span className="sm:hidden">Share</span>
      <span className="max-sm:hidden">Your share</span> {cents}
    </span>
  )
}

/**
 * A row's "⋯" menu (Gr8r's row options) with Edit and Delete. `edit` is a
 * page to go to, a form to open in a dialog, or a whole dialog of its own
 * (`dialog`, given its open state: the expense dialog); deleting asks first.
 */
export function RowActions({
  name,
  edit,
  deleteDescription = 'This can’t be undone.',
  onDelete,
  items,
}: {
  /** More menu entries above Delete (e.g. Comments). */
  items?: React.ReactNode
  /** What the row is called, for the menu's label and the dialogs. */
  name: string
  edit:
    | { href: string }
    | {
        title: string
        description?: React.ReactNode
        form: (close: () => void) => React.ReactNode
      }
    | {
        dialog: (state: { open: boolean; onOpenChange: (open: boolean) => void }) => React.ReactNode
      }
  deleteDescription?: string
  onDelete: () => Promise<boolean>
}) {
  const router = useAppRouter()
  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState(false)

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Options for ${name}`}
              title="Options"
            />
          }
        >
          <Ellipsis />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-36">
          <DropdownMenuItem
            onClick={() => ('href' in edit ? router.push(edit.href) : setEditing(true))}
          >
            <Pencil />
            Edit
          </DropdownMenuItem>
          {items}
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={() => setDeleting(true)}>
            <Trash2 />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {editing && 'dialog' in edit && edit.dialog({ open: editing, onOpenChange: setEditing })}
      {editing && 'form' in edit && (
        <EditDialog
          open={editing}
          onOpenChange={setEditing}
          title={edit.title}
          description={edit.description}
        >
          {edit.form}
        </EditDialog>
      )}
      {deleting && (
        <ConfirmAction
          open={deleting}
          onOpenChange={setDeleting}
          title={`Delete “${name}”?`}
          description={deleteDescription}
          onConfirm={onDelete}
        />
      )}
    </>
  )
}

/**
 * Where settled history starts in a list that shows it (the server lists
 * the open rows first, then those marked `settled`): the index to put a
 * `SettledDivider` before, or null when none are in the list.
 */
export function settledBreak(items: Array<{ settled?: boolean }>) {
  const at = items.findIndex((e) => e.settled)
  return at < 0 ? null : at
}

/** The line in a table where settled history starts. */
export function SettledDivider({ through }: { through: string }) {
  return (
    <TableRow className="border-b-0">
      <TableCell colSpan={6} className="bg-sunken py-1.5 text-2xs font-medium tracking-wide text-faint uppercase">
        <span className="flex items-center gap-1.5">
          <CircleCheck className="size-3.5 text-positive" aria-hidden="true" />
          Settled up on {formatDate(through)}
        </span>
      </TableCell>
    </TableRow>
  )
}

/**
 * The bar at the foot of a list with settled history: everything up to
 * `through` is paid off, folded away until "Show settled" opens it. `alone`
 * when it's all the list has (everything is settled and folded away).
 */
export function SettledHistory({
  through,
  shown,
  alone = false,
  onToggle,
}: {
  through: string
  shown: boolean
  alone?: boolean
  onToggle: () => void
}) {
  return (
    <div
      data-slot="settled-history"
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5',
        alone ? 'py-5' : 'border-t border-divider py-2.5',
      )}
    >
      <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-positive/12 text-positive [&_svg]:size-4">
        <CircleCheck aria-hidden="true" />
      </span>
      <span className="grid min-w-0 flex-1">
        <span className="text-sm font-medium">
          {alone ? 'All settled up' : `Settled up on ${formatDate(through)}`}
        </span>
        <span className="text-xs text-muted-foreground">
          {alone
            ? `Everything up to ${formatDate(through)} is paid off.`
            : shown
              ? 'Everything under the line is paid off.'
              : 'Earlier expenses and payments are paid off and folded away.'}
        </span>
      </span>
      <Button variant="outline" size="sm" onClick={onToggle} aria-expanded={shown}>
        {shown ? <ChevronUp /> : <ChevronDown />}
        {shown ? 'Hide settled' : 'Show settled'}
      </Button>
    </div>
  )
}
