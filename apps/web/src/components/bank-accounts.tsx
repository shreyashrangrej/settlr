'use client'

import { useState } from 'react'
import { convexQuery, useConvexMutation } from '@convex-dev/react-query'
import { useQuery } from '@tanstack/react-query'
import { Landmark, Pencil, Plus } from 'lucide-react'

import { FormDialog } from '#/components/form-dialog'
import { AmountInput, CurrencySelect } from '#/components/form-fields'
import { useAction } from '#/components/ledger'
import { useAppRouter } from '#/components/navigation-progress'
import type { BankOption } from '#/components/payment-method'
import { Button } from '#/components/ui/button'
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '#/components/ui/field'
import { Input } from '#/components/ui/input'
import { Spinner } from '#/components/ui/spinner'
import { readPreferences } from '#/lib/preferences'
import { cn } from '#/lib/utils'
import {
  BANK_NAME_MAX,
  bankAccountForm,
  parseBalanceToCents,
  type BankAccountForm,
} from '@settlr/shared/banks'
import { formatMoney } from '@settlr/shared/format'
import type { Currency, PaymentMethod } from '@settlr/shared/schemas'
import type { Id } from '@settlr/backend/convex/_generated/dataModel'
import { api } from '@settlr/backend/convex/_generated/api'

// Bank accounts: adding and editing them, and picking one under "Paid with".
// The pages are (app)/banks.

/** A balance, red with a minus sign when the account is overdrawn. */
export function BankBalance({
  cents,
  currency,
  className,
}: {
  cents: number
  currency: Currency
  className?: string
}) {
  return (
    <span className={cn('tabular-nums', cents < 0 && 'text-destructive', className)}>
      {formatMoney(cents, currency)}
    </span>
  )
}

/**
 * The bank account something was paid from, for a form's `PaymentMethodChip`
 * (spread `chip` on it) and its mutation (`bankAccountId`). Only accounts in
 * one of `currencies` can pay, and only whoever paid can pick one: for
 * anyone else it's left out, which keeps the payer's.
 */
export function useBankChoice(
  initial: string | null | undefined,
  {
    method,
    youPaid,
    currencies,
  }: { method: PaymentMethod | null; youPaid: boolean; currencies: Array<Currency> },
) {
  const [bankId, setBankId] = useState<string | null>(initial ?? null)
  const { data } = useQuery(convexQuery(api.banks.mine, {}))
  const banks = data?.filter((b) => currencies.includes(b.currency))
  // One that's been removed since, or is in another currency, goes as none.
  const picked = method === 'upi' && (!banks || banks.some((b) => b.id === bankId)) ? bankId : null
  return {
    chip: { banks: youPaid ? banks : undefined, bankId: picked, onBankChange: setBankId } satisfies {
      banks?: Array<BankOption>
      bankId: string | null
      onBankChange: (id: string | null) => void
    },
    bankAccountId: youPaid ? (picked as Id<'bankAccounts'> | null) : undefined,
  }
}

export type BankValue = BankOption

/** Adds an account, or edits `bank`; `onDone` gets the id. */
function BankForm({ bank, onDone }: { bank?: BankValue; onDone: (id: string) => void }) {
  const create = useConvexMutation(api.banks.create)
  const update = useConvexMutation(api.banks.update)
  const [name, setName] = useState(bank?.name ?? '')
  const [last4, setLast4] = useState(bank?.last4 ?? '')
  // The dialog only renders in the browser, so preferences can be read here.
  const [currency, setCurrency] = useState<Currency>(
    () => bank?.currency ?? readPreferences().defaultCurrency,
  )
  const [startedAt] = useState(bank ? (bank.balanceCents / 100).toFixed(2) : '')
  const [balance, setBalance] = useState(startedAt)
  const { run, pending, error, setError } = useAction(
    async ({ balanceCents, ...values }: BankAccountForm) => {
      if (!bank) return await create({ ...values, balanceCents })
      await update({
        bankId: bank.id as Id<'bankAccounts'>,
        name: values.name,
        last4: values.last4,
        // Only a new one: something may have come off it meanwhile.
        balanceCents: balance === startedAt ? undefined : balanceCents,
      })
      return bank.id
    },
    { success: bank ? 'Saved' : 'Bank account added' },
  )

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault()
    const balanceCents = parseBalanceToCents(balance)
    if (balanceCents === null) {
      setError('Enter the balance as an amount, like 12500.')
      return
    }
    const parsed = bankAccountForm.safeParse({ name, last4, currency, balanceCents })
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check the form')
      return
    }
    const done = await run(parsed.data)
    if (done) onDone(done.value)
  }

  return (
    <form noValidate onSubmit={onSubmit}>
      <FieldGroup>
        <div className="grid grid-cols-[1fr_7rem] gap-3">
          <Field>
            <FieldLabel htmlFor="bank-name">Bank name</FieldLabel>
            <Input
              id="bank-name"
              value={name}
              maxLength={BANK_NAME_MAX}
              placeholder="HDFC Savings"
              autoFocus
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="bank-last4">Last 4 digits</FieldLabel>
            <Input
              id="bank-last4"
              value={last4}
              inputMode="numeric"
              maxLength={4}
              placeholder="1234"
              autoComplete="off"
              onChange={(e) => setLast4(e.target.value.replace(/\D/g, ''))}
            />
          </Field>
        </div>
        <div className={cn(!bank && 'grid grid-cols-[1fr_7rem] gap-3')}>
          <Field>
            <FieldLabel htmlFor="bank-balance">{bank ? 'Balance' : 'Balance now'}</FieldLabel>
            <AmountInput id="bank-balance" value={balance} onChange={setBalance} currency={currency} />
          </Field>
          {/* Fixed once it's added: what came off it is in this currency. */}
          {!bank && (
            <Field>
              <FieldLabel htmlFor="bank-currency">Currency</FieldLabel>
              <CurrencySelect id="bank-currency" value={currency} onChange={setCurrency} />
            </Field>
          )}
        </div>
        <FieldDescription className="-mt-2">
          {bank
            ? 'Change it when money comes in, or when it’s out of step with your bank.'
            : 'What’s in the account today. What you pay by UPI from now on comes off it.'}
        </FieldDescription>
        {error && <FieldError>{error}</FieldError>}
        <Button type="submit" disabled={pending} className="justify-self-end">
          {pending && <Spinner />}
          {bank ? 'Save' : 'Add bank'}
        </Button>
      </FieldGroup>
    </form>
  )
}

/** The header button that adds an account, then opens its page. */
export function AddBank({ variant = 'default' }: { variant?: 'default' | 'outline' }) {
  const router = useAppRouter()
  return (
    <FormDialog
      trigger={<Button variant={variant} />}
      label={
        <>
          {variant === 'default' ? <Plus /> : <Landmark />}
          Add bank
        </>
      }
      title="Add a bank account"
      description="Pick it under “Paid with” when you pay by UPI, and the amount comes off its balance."
    >
      {(close) => (
        <BankForm
          onDone={(id) => {
            close()
            router.push(`/banks/${id}`)
          }}
        />
      )}
    </FormDialog>
  )
}

/** The header button that edits an account and its balance. */
export function EditBank({ bank }: { bank: BankValue }) {
  return (
    <FormDialog
      trigger={<Button variant="outline" />}
      label={
        <>
          <Pencil />
          Edit balance
        </>
      }
      title={`Edit ${bank.name}`}
    >
      {(close) => <BankForm bank={bank} onDone={close} />}
    </FormDialog>
  )
}
