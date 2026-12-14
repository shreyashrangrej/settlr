'use client'

import { Banknote, ChevronDown, CreditCard, Smartphone, WalletCards } from 'lucide-react'

import { Button } from '#/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { cn } from '#/lib/utils'
import {
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  isPaymentMethod,
  type PaymentMethod,
} from '@settlr/shared/schemas'

// How an expense or a settle-up payment was paid: cash, UPI or a credit
// card. Optional everywhere; unset, nothing is shown.

export const PAYMENT_METHOD_ICONS: Record<PaymentMethod, React.ComponentType<{ className?: string }>> =
  {
    cash: Banknote,
    upi: Smartphone,
    card: CreditCard,
  }

/** The short name rows show: "Card" rather than "Credit card". */
const SHORT: Record<PaymentMethod, string> = { cash: 'Cash', upi: 'UPI', card: 'Card' }

/**
 * "Paid with" as a chip that opens a menu (the expense dialog's property
 * chips, and the settle-up forms). `className` sizes it like its
 * neighbours.
 */
export function PaymentMethodChip({
  id,
  value,
  onChange,
  className,
}: {
  id?: string
  value: PaymentMethod | null
  onChange: (value: PaymentMethod | null) => void
  className?: string
}) {
  const Icon = value ? PAYMENT_METHOD_ICONS[value] : WalletCards
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            id={id}
            type="button"
            variant="outline"
            size="sm"
            className={cn(className, !value && 'text-muted-foreground')}
            aria-label={value ? `Paid with: ${PAYMENT_METHOD_LABELS[value]}` : 'Paid with: not noted'}
          />
        }
      >
        <Icon className={value ? 'text-primary' : 'text-faint'} />
        {value ? PAYMENT_METHOD_LABELS[value] : 'Paid with…'}
        <ChevronDown className="text-faint" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-44">
        <DropdownMenuRadioGroup
          value={value ?? 'none'}
          onValueChange={(next: string) => onChange(isPaymentMethod(next) ? next : null)}
        >
          {PAYMENT_METHODS.map((method) => {
            const MethodIcon = PAYMENT_METHOD_ICONS[method]
            return (
              <DropdownMenuRadioItem key={method} value={method} closeOnClick>
                <MethodIcon />
                {PAYMENT_METHOD_LABELS[method]}
              </DropdownMenuRadioItem>
            )
          })}
          <DropdownMenuSeparator />
          <DropdownMenuRadioItem value="none" closeOnClick>
            Not noted
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * How it was paid, as a small chip beside a row's title: the icon always,
 * the name from `sm` up (narrow rows keep their room for the title).
 */
export function PaymentMethodTag({
  method,
  className,
}: {
  method: PaymentMethod | null | undefined
  className?: string
}) {
  if (!method) return null
  const Icon = PAYMENT_METHOD_ICONS[method]
  const label = `Paid with ${PAYMENT_METHOD_LABELS[method].toLowerCase().replace('upi', 'UPI')}`
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex shrink-0 items-center gap-0.5 rounded-md bg-tile px-1 py-px text-2xs font-medium text-muted-foreground',
        className,
      )}
    >
      <Icon className="size-3" aria-hidden="true" />
      <span className="hidden sm:inline" aria-hidden="true">
        {SHORT[method]}
      </span>
    </span>
  )
}
