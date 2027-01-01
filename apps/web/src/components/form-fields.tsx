'use client'

import { useState } from 'react'
import dynamic from 'next/dynamic'
import { CalendarIcon } from 'lucide-react'

import { Button } from '#/components/ui/button'
import { Spinner } from '#/components/ui/spinner'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from '#/components/ui/input-group'
import { Popover, PopoverContent, PopoverTrigger } from '#/components/ui/popover'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#/components/ui/select'
import { categoryLabel, formatDate } from '@settlr/shared/format'
import { CATEGORIES, CURRENCIES, type Category, type Currency } from '@settlr/shared/schemas'
import { cn } from '#/lib/utils'

// Form controls shared by the expense, payment and filter forms.

export type Option<T extends string> = { value: T; label: string }

/** A Base UI select over a fixed list of options. */
export function SelectField<T extends string>({
  id,
  value,
  onChange,
  options,
  size,
  className,
  'aria-label': ariaLabel,
}: {
  id?: string
  value: T
  onChange: (value: T) => void
  options: Array<Option<T>>
  /** `sm` is the toolbar size (26px from `sm`). */
  size?: 'default' | 'sm'
  className?: string
  'aria-label'?: string
}) {
  return (
    <Select
      items={options}
      value={value}
      onValueChange={(next) => {
        if (next !== null) onChange(next as T)
      }}
    >
      <SelectTrigger
        id={id}
        size={size}
        aria-label={ariaLabel}
        className={cn('w-full', className)}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

const currencyOptions = CURRENCIES.map((c) => ({ value: c, label: c }))

export function CurrencySelect(props: {
  id?: string
  value: Currency
  onChange: (currency: Currency) => void
  className?: string
}) {
  return <SelectField {...props} options={currencyOptions} />
}

const categoryOptions = CATEGORIES.map((c) => ({ value: c, label: categoryLabel(c) }))

/** A plain category select, for compact forms (the Recurring and Inbox pages). */
export function CategorySelect(props: {
  id?: string
  value: Category
  onChange: (category: Category) => void
  className?: string
}) {
  return <SelectField {...props} options={categoryOptions} />
}

/** A money input with the currency code shown inside it. */
export function AmountInput({
  id,
  value,
  onChange,
  currency,
  invalid,
}: {
  id: string
  value: string
  onChange: (value: string) => void
  currency: Currency
  invalid?: boolean
}) {
  return (
    <InputGroup>
      <InputGroupInput
        id={id}
        inputMode="decimal"
        autoComplete="off"
        placeholder="0.00"
        value={value}
        aria-invalid={invalid || undefined}
        onChange={(e) => onChange(e.target.value)}
        className="tabular-nums"
      />
      <InputGroupAddon align="inline-end">
        <InputGroupText>{currency}</InputGroupText>
      </InputGroupAddon>
    </InputGroup>
  )
}

const LazyCalendar = dynamic(
  () => import('#/components/ui/calendar').then((m) => m.Calendar),
  {
    ssr: false,
    loading: () => (
      <div className="grid h-[298px] w-[252px] place-items-center">
        <Spinner />
      </div>
    ),
  },
)

// The calendar works with local-time Dates; the app stores `YYYY-MM-DD`.
function fromIsoDate(value: string) {
  const [year, month, day] = value.split('-').map(Number)
  return new Date(year, month - 1, day)
}

function toIsoDate(date: Date) {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/**
 * A date field: a button showing the date that opens shadcn's calendar in a
 * popover. `value` is a `YYYY-MM-DD` string. The label uses the fixed-locale
 * `formatDate`, so it renders the same on the server; the calendar itself
 * only renders in the browser, once opened.
 */
export function DatePicker({
  id,
  value,
  onChange,
  className,
  variant = 'field',
  startYear = 2000,
  yearsAhead = 5,
  clearable = false,
  'aria-label': ariaLabel,
}: {
  id?: string
  value: string
  onChange: (value: string) => void
  className?: string
  /** The years the calendar goes back to, and on from this one. */
  startYear?: number
  yearsAhead?: number
  /** For an optional date: adds a Clear button, which sends ''. */
  clearable?: boolean
  /** `chip` is the expense dialog's compact property chip (Gr8r's form chips). */
  variant?: 'field' | 'chip'
  'aria-label'?: string
}) {
  const [open, setOpen] = useState(false)
  const selected = value ? fromIsoDate(value) : undefined

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            id={id}
            type="button"
            variant="outline"
            size={variant === 'chip' ? 'sm' : 'default'}
            aria-label={ariaLabel}
            className={cn(
              variant === 'chip'
                ? 'h-7.5 gap-1.5 px-2 font-medium sm:h-6.5 sm:px-2'
                : 'w-full justify-start bg-field px-[calc(--spacing(3)-1px)] font-normal dark:bg-field',
              className,
            )}
          />
        }
      >
        <CalendarIcon className="text-muted-foreground" />
        {value ? formatDate(value) : <span className="text-muted-foreground">Pick a date</span>}
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        {open && (
          <LazyCalendar
            mode="single"
            selected={selected}
            defaultMonth={selected}
            captionLayout="dropdown"
            startMonth={new Date(startYear, 0)}
            endMonth={new Date(new Date().getFullYear() + yearsAhead, 11)}
            onSelect={(date) => {
              if (!date) return
              onChange(toIsoDate(date))
              setOpen(false)
            }}
          />
        )}
        {clearable && value && (
          <div className="border-t border-divider p-1.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="w-full"
              onClick={() => {
                onChange('')
                setOpen(false)
              }}
            >
              Clear date
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
