'use client'

import { Banknote, ChevronDown, CreditCard, Landmark, Smartphone, WalletCards } from 'lucide-react'

import { Button } from '#/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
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
  type Currency,
  type PaymentMethod,
} from '@settlr/shared/schemas'
import { formatMoney } from '@settlr/shared/format'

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

/** One of your credit cards, as the "Paid with" menu lists it. */
export type CardOption = { id: string; name: string; last4: string | null }

/** "HDFC Regalia ··4242". */
export function cardLabel(card: CardOption) {
  return card.last4 ? `${card.name} ··${card.last4}` : card.name
}

/** One of your bank accounts, as the "Paid with" menu lists it. */
export type BankOption = CardOption & { currency: Currency; balanceCents: number }

/** "HDFC Savings ··1234". */
export const accountLabel = cardLabel

/**
 * "Paid with" as a chip that opens a menu (the expense dialog's property
 * chips, and the settle-up forms). `className` sizes it like its
 * neighbours. With `cards` (your credit cards, when you paid), each is a
 * choice too: picking one sets the method to card and calls `onCardChange`.
 * With `banks` (your bank accounts) it's the same for UPI (see
 * `useBankChoice` in bank-accounts.tsx).
 */
export function PaymentMethodChip({
  id,
  value,
  onChange,
  cards,
  cardId = null,
  onCardChange,
  banks,
  bankId = null,
  onBankChange,
  className,
}: {
  id?: string
  value: PaymentMethod | null
  onChange: (value: PaymentMethod | null) => void
  cards?: Array<CardOption>
  cardId?: string | null
  onCardChange?: (cardId: string | null) => void
  banks?: Array<BankOption>
  bankId?: string | null
  onBankChange?: (bankId: string | null) => void
  className?: string
}) {
  const card = value === 'card' && cardId ? cards?.find((c) => c.id === cardId) : undefined
  const bank = value === 'upi' && bankId ? banks?.find((b) => b.id === bankId) : undefined
  // The card or bank picked, by name.
  const from = card ? cardLabel(card) : bank ? accountLabel(bank) : null
  const Icon = value ? PAYMENT_METHOD_ICONS[value] : WalletCards
  const choose = (next: string) => {
    const [kind, id = null] = next.split(':')
    onChange(kind === 'bank' ? 'upi' : isPaymentMethod(kind) ? kind : null)
    onCardChange?.(kind === 'card' ? id : null)
    onBankChange?.(kind === 'bank' ? id : null)
  }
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
            aria-label={
              from
                ? `Paid with: ${from}${bank ? ' (UPI)' : ''}`
                : value
                  ? `Paid with: ${PAYMENT_METHOD_LABELS[value]}`
                  : 'Paid with: not noted'
            }
          />
        }
      >
        <Icon className={value ? 'text-primary' : 'text-faint'} />
        <span className="max-w-40 truncate">
          {from ?? (value ? PAYMENT_METHOD_LABELS[value] : 'Paid with…')}
        </span>
        <ChevronDown className="text-faint" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className={banks && banks.length > 0 ? 'w-68' : 'w-56'}>
        <DropdownMenuRadioGroup
          value={card ? `card:${card.id}` : bank ? `bank:${bank.id}` : (value ?? 'none')}
          onValueChange={choose}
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
          {banks && banks.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuLabel>UPI from your bank</DropdownMenuLabel>
                {banks.map((b) => (
                  <DropdownMenuRadioItem key={b.id} value={`bank:${b.id}`} closeOnClick>
                    <Landmark />
                    <span className="min-w-0 truncate">{accountLabel(b)}</span>
                    <span
                      className={cn(
                        'ml-auto shrink-0 text-xs tabular-nums',
                        b.balanceCents < 0 ? 'text-destructive' : 'text-faint',
                      )}
                    >
                      {formatMoney(b.balanceCents, b.currency)}
                    </span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuGroup>
            </>
          )}
          {cards && cards.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuLabel>Your cards</DropdownMenuLabel>
                {cards.map((c) => (
                  <DropdownMenuRadioItem key={c.id} value={`card:${c.id}`} closeOnClick>
                    <CreditCard />
                    <span className="truncate">{cardLabel(c)}</span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuGroup>
            </>
          )}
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
