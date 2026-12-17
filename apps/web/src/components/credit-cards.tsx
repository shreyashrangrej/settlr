'use client'

import { useState } from 'react'
import { useConvexMutation } from '@convex-dev/react-query'
import { CreditCard, Pencil, Plus } from 'lucide-react'

import { FormDialog } from '#/components/form-dialog'
import { AmountInput, CurrencySelect, SelectField } from '#/components/form-fields'
import { useAction } from '#/components/ledger'
import { useAppRouter } from '#/components/navigation-progress'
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
import { CARD_NAME_MAX, creditCardForm, ordinal } from '@settlr/shared/cards'
import { formatMoney, parseAmountToCents } from '@settlr/shared/format'
import type { Currency } from '@settlr/shared/schemas'
import type { Id } from '@settlr/backend/convex/_generated/dataModel'
import { api } from '@settlr/backend/convex/_generated/api'

// Credit cards: adding and editing them. The pages are (app)/cards; the
// expense dialog's "Paid with" chip lists them.

export type CreditCardValue = {
  id: string
  name: string
  last4: string | null
  statementDay: number
  dueDay: number
  currency: Currency
  limitCents: number | null
}

/** A bill's total: "₹1,200 + $40", or a zero in the card's currency. */
export function billAmount(totals: Array<{ currency: Currency; cents: number }>, currency: Currency) {
  return totals.length > 0
    ? totals.map((t) => formatMoney(t.cents, t.currency)).join(' + ')
    : formatMoney(0, currency)
}

/**
 * How a bill sits against the card's limit: only what's in the card's own
 * currency counts, and `note` says so when there's more on it.
 */
export function limitUse(
  totals: Array<{ currency: Currency; cents: number }>,
  card: { currency: Currency; limitCents: number | null },
) {
  if (!card.limitCents) return null
  const used = totals.find((t) => t.currency === card.currency)?.cents ?? 0
  return {
    used,
    left: card.limitCents - used,
    percent: Math.round((used / card.limitCents) * 100),
    note: totals.some((t) => t.currency !== card.currency) ? ` (${card.currency} only)` : '',
  }
}

const DAYS = Array.from({ length: 31 }, (_, i) => ({
  value: String(i + 1),
  label: ordinal(i + 1),
}))

/** Adds a card, or edits `card`; `onDone` gets the id. */
function CardForm({ card, onDone }: { card?: CreditCardValue; onDone: (id: string) => void }) {
  const create = useConvexMutation(api.creditCards.create)
  const update = useConvexMutation(api.creditCards.update)
  const [name, setName] = useState(card?.name ?? '')
  const [last4, setLast4] = useState(card?.last4 ?? '')
  const [statementDay, setStatementDay] = useState(String(card?.statementDay ?? 1))
  const [dueDay, setDueDay] = useState(String(card?.dueDay ?? 20))
  // The dialog only renders in the browser, so preferences can be read here.
  const [currency, setCurrency] = useState<Currency>(
    () => card?.currency ?? readPreferences().defaultCurrency,
  )
  const [limit, setLimit] = useState(card?.limitCents ? (card.limitCents / 100).toFixed(2) : '')
  const { run, pending, error, setError } = useAction(
    async (values: {
      name: string
      last4: string
      statementDay: number
      dueDay: number
      currency: Currency
      limitCents: number | null
    }) => {
      if (!card) return await create(values)
      await update({ cardId: card.id as Id<'creditCards'>, ...values })
      return card.id
    },
    { success: card ? 'Saved' : 'Card added' },
  )

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault()
    const limitCents = limit.trim() ? parseAmountToCents(limit) : null
    if (limit.trim() && limitCents === null) {
      setError('Enter the credit limit as an amount, or leave it empty.')
      return
    }
    const parsed = creditCardForm.safeParse({
      name,
      last4,
      statementDay: Number(statementDay),
      dueDay: Number(dueDay),
      currency,
      limitCents,
    })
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
            <FieldLabel htmlFor="card-name">Card name</FieldLabel>
            <Input
              id="card-name"
              value={name}
              maxLength={CARD_NAME_MAX}
              placeholder="HDFC Regalia"
              autoFocus
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="card-last4">Last 4 digits</FieldLabel>
            <Input
              id="card-last4"
              value={last4}
              inputMode="numeric"
              maxLength={4}
              placeholder="4242"
              autoComplete="off"
              onChange={(e) => setLast4(e.target.value.replace(/\D/g, ''))}
            />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field>
            <FieldLabel htmlFor="card-statement">Bill generated on</FieldLabel>
            <SelectField
              id="card-statement"
              value={statementDay}
              onChange={setStatementDay}
              options={DAYS}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="card-due">Payment due on</FieldLabel>
            <SelectField id="card-due" value={dueDay} onChange={setDueDay} options={DAYS} />
          </Field>
        </div>
        <FieldDescription className="-mt-2">
          Days of the month. A bill covers what you spent since the last one, up to and including
          its day.
        </FieldDescription>
        <div className="grid grid-cols-[7rem_1fr] gap-3">
          <Field>
            <FieldLabel htmlFor="card-currency">Currency</FieldLabel>
            <CurrencySelect id="card-currency" value={currency} onChange={setCurrency} />
          </Field>
          <Field>
            <FieldLabel htmlFor="card-limit">Credit limit (optional)</FieldLabel>
            <AmountInput id="card-limit" value={limit} onChange={setLimit} currency={currency} />
          </Field>
        </div>
        {error && <FieldError>{error}</FieldError>}
        <Button type="submit" disabled={pending} className="justify-self-end">
          {pending && <Spinner />}
          {card ? 'Save' : 'Add card'}
        </Button>
      </FieldGroup>
    </form>
  )
}

/** The header button that adds a card, then opens its page. */
export function AddCreditCard({ variant = 'default' }: { variant?: 'default' | 'outline' }) {
  const router = useAppRouter()
  return (
    <FormDialog
      trigger={<Button variant={variant} />}
      label={
        <>
          {variant === 'default' ? <Plus /> : <CreditCard />}
          Add card
        </>
      }
      title="Add a credit card"
      description="Pick it under “Paid with” when you add an expense, and it adds up to the card’s next bill."
    >
      {(close) => (
        <CardForm
          onDone={(id) => {
            close()
            router.push(`/cards/${id}`)
          }}
        />
      )}
    </FormDialog>
  )
}

/** The header button that edits a card. */
export function EditCreditCard({ card }: { card: CreditCardValue }) {
  return (
    <FormDialog
      trigger={<Button variant="outline" />}
      label={
        <>
          <Pencil />
          Edit
        </>
      }
      title={`Edit ${card.name}`}
    >
      {(close) => <CardForm card={card} onDone={close} />}
    </FormDialog>
  )
}
