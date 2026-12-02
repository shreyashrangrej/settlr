'use client'

import { useState } from 'react'
import { useConvexMutation } from '@convex-dev/react-query'
import { Pencil, Tags } from 'lucide-react'
import type { FunctionReturnType } from 'convex/server'

import { CategoriesDialog, useCustomCategories } from '#/components/categories-dialog'
import { CategoryIcon, categoryName } from '#/components/category'
import { useAction } from '#/components/ledger'
import { Button } from '#/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '#/components/ui/card'
import { Input } from '#/components/ui/input'
import { Progress } from '#/components/ui/progress'
import { formatMoney, parseAmountToCents } from '@settlr/shared/format'
import { CATEGORIES, type CustomCategory } from '@settlr/shared/schemas'
import type { Id } from '@settlr/backend/convex/_generated/dataModel'
import { cn } from '#/lib/utils'
import { api } from '@settlr/backend/convex/_generated/api'

type Budgets = FunctionReturnType<typeof api.budgets.list>
type Spending = FunctionReturnType<typeof api.budgets.monthSpending>

/**
 * Limits per category inside each monthly budget ("₹8,000 of it on food"),
 * with this month's spending against them: the built-in categories, then
 * your own, which "Edit categories" adds to and changes.
 */
export function CategoryBudgets({ budgets, spending }: { budgets: Budgets; spending: Spending }) {
  const custom = useCustomCategories()
  if (budgets.length === 0) return null
  return (
    <>
      {budgets.map((budget) => {
        const spent = spending.find((s) => s.currency === budget.currency)?.byCategory ?? {}
        return (
          <Card key={budget.currency}>
            <CardHeader>
              <CardTitle>Category limits · {budget.currency}</CardTitle>
              <CardDescription>
                Optional limits inside your {formatMoney(budget.amountCents, budget.currency)} budget.
              </CardDescription>
              <CardAction>
                <CategoriesDialog
                  trigger={<Button variant="outline" size="sm" />}
                >
                  <Tags />
                  Edit categories
                </CategoriesDialog>
              </CardAction>
            </CardHeader>
            <CardContent className="grid gap-3">
              {CATEGORIES.map((category) => (
                <CategoryRow
                  key={category}
                  currency={budget.currency}
                  category={category}
                  limit={budget.byCategory[category] ?? null}
                  spent={spent[category] ?? 0}
                />
              ))}
              {custom.map((category) => (
                <CategoryRow
                  key={category.id}
                  currency={budget.currency}
                  category="other"
                  customCategory={category}
                  limit={budget.byCategory[category.id] ?? null}
                  spent={spent[category.id] ?? 0}
                />
              ))}
            </CardContent>
          </Card>
        )
      })}
    </>
  )
}

function CategoryRow({
  currency,
  category,
  customCategory,
  limit,
  spent,
}: {
  currency: Budgets[number]['currency']
  category: (typeof CATEGORIES)[number]
  customCategory?: CustomCategory
  limit: number | null
  spent: number
}) {
  // What the limit is kept under: the built-in category or yours.
  const key = (customCategory?.id ?? category) as (typeof CATEGORIES)[number] | Id<'categories'>
  const name = categoryName({ category, customCategory })
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(limit ? (limit / 100).toFixed(0) : '')
  const save = useAction(useConvexMutation(api.budgets.setCategory), { toastErrors: true })
  const pct = limit ? Math.min(100, Math.round((spent / limit) * 100)) : 0
  const over = limit !== null && spent > limit

  return (
    <div className="grid gap-1.5">
      <div className="flex items-center gap-2.5 text-sm">
        <CategoryIcon category={category} customCategory={customCategory} />
        <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
        {editing ? (
          <form
            className="flex items-center gap-1.5"
            onSubmit={async (event) => {
              event.preventDefault()
              const cents = value.trim() ? parseAmountToCents(value) : null
              if (value.trim() && cents === null) return
              if (await save.run({ currency, category: key, amountCents: cents })) setEditing(false)
            }}
          >
            <Input
              aria-label={`${name} limit`}
              inputMode="decimal"
              value={value}
              placeholder="No limit"
              autoFocus
              onChange={(e) => setValue(e.target.value)}
              className="w-24 text-right tabular-nums"
            />
            <Button type="submit" size="sm" disabled={save.pending}>
              Save
            </Button>
          </form>
        ) : (
          <>
            <span className={cn('tabular-nums', over ? 'text-destructive' : 'text-muted-foreground')}>
              {formatMoney(spent, currency)}
              {limit !== null && ` of ${formatMoney(limit, currency)}`}
            </span>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Set ${name} limit`}
              onClick={() => setEditing(true)}
            >
              <Pencil />
            </Button>
          </>
        )}
      </div>
      {limit !== null && (
        <Progress
          value={pct}
          aria-label={`${name} used`}
          className={cn(over && '[&_[data-slot=progress-indicator]]:bg-destructive')}
        />
      )}
    </div>
  )
}
