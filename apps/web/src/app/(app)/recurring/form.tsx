'use client'

import { useId, useState } from 'react'
import { convexQuery, useConvexMutation } from '@convex-dev/react-query'
import { useQuery } from '@tanstack/react-query'
import type { FunctionReturnType } from 'convex/server'

import { useCustomCategories } from '#/components/categories-dialog'
import { AmountInput, CurrencySelect, DatePicker, SelectField } from '#/components/form-fields'
import { useAction } from '#/components/ledger'
import { useBankChoice } from '#/components/bank-accounts'
import { PaymentMethodChip } from '#/components/payment-method'
import { RepeatSelect } from '#/components/repeat-select'
import { Button } from '#/components/ui/button'
import { Checkbox } from '#/components/ui/checkbox'
import { Field, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet } from '#/components/ui/field'
import { Input } from '#/components/ui/input'
import { Spinner } from '#/components/ui/spinner'
import { readPreferences } from '#/lib/preferences'
import { categoryLabel, parseAmountToCents } from '@settlr/shared/format'
import {
  CATEGORIES,
  isCategory,
  type Currency,
  type Frequency,
  type PaymentMethod,
} from '@settlr/shared/schemas'
import { api } from '@settlr/backend/convex/_generated/api'
import type { Id } from '@settlr/backend/convex/_generated/dataModel'

export type RecurringRow = FunctionReturnType<typeof api.recurring.list>[number]

/**
 * Sets up a personal expense that repeats, or edits `row`, any kind: one
 * with a friend or in a group also has who pays it and how it's shared.
 */
export function RecurringForm({
  today,
  row,
  onSaved,
}: {
  today: string
  row?: RecurringRow
  onSaved: () => void
}) {
  const id = useId()
  const create = useConvexMutation(api.recurring.create)
  const update = useConvexMutation(api.recurring.update)
  const kind = row?.kind ?? 'personal'
  const [description, setDescription] = useState(row?.description ?? '')
  const [amount, setAmount] = useState(row ? (row.amountCents / 100).toFixed(2) : '')
  const [currency, setCurrency] = useState<Currency>(() => row?.currency ?? readPreferences().defaultCurrency)
  // A built-in category, or the id of one of your own.
  const [category, setCategory] = useState<string>(row?.customCategory?.id ?? row?.category ?? 'utilities')
  // Fixed while the form is open: `row` is live, and the daily job moves its date on.
  const [startedOn] = useState(row?.nextDate ?? today)
  const [date, setDate] = useState(startedOn)
  const [frequency, setFrequency] = useState<Frequency>(row?.frequency ?? 'monthly')
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | null>(row?.paymentMethod ?? null)
  const [forMember, setForMember] = useState(row?.familyMember?.id ?? 'me')
  const [paidBy, setPaidBy] = useState(row?.paidBy ?? 'me')
  const [split, setSplit] = useState(row?.split ?? 'equal')
  const [splitAmong, setSplitAmong] = useState(row?.splitAmong ?? [])

  // The row's own category and family member are offered before the lists load.
  const own = useCustomCategories()
  const saved = row?.customCategory
  const categories = [
    ...CATEGORIES.map((c) => ({ value: c as string, label: categoryLabel(c) })),
    ...(saved && !own.some((c) => c.id === saved.id) ? [saved, ...own] : own).map((c) => ({
      value: c.id,
      label: c.name,
    })),
  ]
  const { data: family = [] } = useQuery({
    ...convexQuery(api.family.list, {}),
    enabled: kind === 'personal',
  })
  const tagged = row?.familyMember
  const members = tagged && !family.some((m) => m.id === tagged.id) ? [tagged, ...family] : family

  // Null once the group is deleted or you've left it.
  const { data: group } = useQuery({
    ...convexQuery(api.groups.get, { groupId: row?.groupId ?? '' }),
    enabled: kind === 'group',
  })
  // Someone in it may have left since it was set up.
  const payer = group && !group.members.some((m) => m.id === paidBy) ? group.meMemberId : paidBy
  const sharing = group ? group.members.map((m) => m.id).filter((m) => splitAmong.includes(m)) : splitAmong

  const { chip, bankAccountId } = useBankChoice(row?.bankAccountId, {
    method: paymentMethod,
    youPaid: kind === 'personal' || (kind === 'friend' ? paidBy === 'me' : payer === group?.meMemberId),
    currencies: [currency],
  })

  const friendName = row?.where ?? 'Your friend'

  const { run, pending, error, setError } = useAction(
    async (amountCents: number) => {
      const common = {
        description,
        amountCents,
        currency,
        ...(isCategory(category)
          ? { category, customCategoryId: null }
          : { category: 'other' as const, customCategoryId: category as Id<'categories'> }),
        paymentMethod,
        bankAccountId,
        frequency,
      }
      const familyMemberId = forMember === 'me' ? null : (forMember as Id<'familyMembers'>)
      if (!row) {
        await create({ kind: 'personal', ...common, familyMemberId: familyMemberId ?? undefined, startDate: date })
        return
      }
      await update({
        recurringId: row.id,
        ...common,
        nextDate: date === startedOn ? undefined : date,
        ...(kind === 'personal'
          ? { familyMemberId }
          : kind === 'friend'
            ? { paidBy, split }
            : { paidBy: payer, splitAmong: sharing }),
      })
    },
    { success: row ? 'Recurring expense updated' : 'Repeating expense set up' },
  )

  if (kind === 'group' && group === null) {
    return (
      <p className="text-sm text-muted-foreground">
        This group is gone, or you’re no longer in it, so this can’t be edited. You can still stop it.
      </p>
    )
  }

  return (
    <form
      noValidate
      onSubmit={async (event) => {
        event.preventDefault()
        const amountCents = parseAmountToCents(amount)
        if (amountCents === null) return setError('Enter an amount like 12.50')
        if (await run(amountCents)) onSaved()
      }}
    >
      <FieldGroup className="gap-4">
        <Field>
          <FieldLabel htmlFor={`${id}-d`}>Description</FieldLabel>
          <Input id={`${id}-d`} value={description} maxLength={80} placeholder="Netflix" onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <div className={kind === 'group' ? undefined : 'grid grid-cols-[1fr_6.5rem] gap-3'}>
          <Field>
            <FieldLabel htmlFor={`${id}-a`}>Amount</FieldLabel>
            <AmountInput id={`${id}-a`} value={amount} onChange={setAmount} currency={currency} />
          </Field>
          {/* A group's expenses are always in its currency. */}
          {kind !== 'group' && (
            <Field>
              <FieldLabel htmlFor={`${id}-c`}>Currency</FieldLabel>
              <CurrencySelect id={`${id}-c`} value={currency} onChange={setCurrency} />
            </Field>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field>
            <FieldLabel htmlFor={`${id}-cat`}>Category</FieldLabel>
            <SelectField id={`${id}-cat`} value={category} onChange={setCategory} options={categories} />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-date`}>{row ? 'Next date' : 'First date'}</FieldLabel>
            <DatePicker id={`${id}-date`} value={date} onChange={setDate} />
          </Field>
        </div>
        <Field>
          <FieldLabel htmlFor={`${id}-r`}>Repeats</FieldLabel>
          <RepeatSelect id={`${id}-r`} value={frequency} onChange={setFrequency} />
        </Field>
        {kind === 'personal' && members.length > 0 && (
          <Field>
            <FieldLabel htmlFor={`${id}-for`}>For</FieldLabel>
            <SelectField
              id={`${id}-for`}
              value={forMember}
              onChange={setForMember}
              options={[{ value: 'me', label: 'You' }, ...members.map((m) => ({ value: m.id as string, label: m.name }))]}
            />
          </Field>
        )}
        {kind === 'friend' && (
          <div className="grid grid-cols-2 gap-3">
            <Field>
              <FieldLabel htmlFor={`${id}-p`}>Paid by</FieldLabel>
              <SelectField
                id={`${id}-p`}
                value={paidBy}
                onChange={setPaidBy}
                options={[
                  { value: 'me', label: 'You' },
                  { value: 'friend', label: friendName },
                ]}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-s`}>Split</FieldLabel>
              <SelectField
                id={`${id}-s`}
                value={split}
                onChange={setSplit}
                options={[
                  { value: 'equal', label: 'Equally' },
                  { value: 'full', label: paidBy === 'me' ? `${friendName} owes all` : 'You owe all' },
                ]}
              />
            </Field>
          </div>
        )}
        {kind === 'group' && group && (
          <>
            <Field>
              <FieldLabel htmlFor={`${id}-p`}>Paid by</FieldLabel>
              <SelectField
                id={`${id}-p`}
                value={payer}
                onChange={setPaidBy}
                options={group.members.map((m) => ({ value: m.id, label: m.id === group.meMemberId ? 'You' : m.name }))}
              />
            </Field>
            <FieldSet className="gap-2">
              <FieldLegend variant="label">Split equally between</FieldLegend>
              {group.members.map((m) => (
                <Field key={m.id} orientation="horizontal">
                  <Checkbox
                    id={`${id}-m-${m.id}`}
                    checked={sharing.includes(m.id)}
                    onCheckedChange={(checked) =>
                      setSplitAmong(checked ? [...sharing, m.id] : sharing.filter((other) => other !== m.id))
                    }
                  />
                  <FieldLabel htmlFor={`${id}-m-${m.id}`} className="font-normal">
                    {m.id === group.meMemberId ? 'You' : m.name}
                  </FieldLabel>
                </Field>
              ))}
            </FieldSet>
          </>
        )}
        <Field orientation="horizontal" className="justify-between">
          <FieldLabel htmlFor={`${id}-m`}>Paid with</FieldLabel>
          <PaymentMethodChip
            id={`${id}-m`}
            value={paymentMethod}
            onChange={setPaymentMethod}
            {...chip}
            className="w-auto flex-none"
          />
        </Field>
        {error && <FieldError>{error}</FieldError>}
        <Button type="submit" disabled={pending || (kind === 'group' && !group)}>
          {pending && <Spinner />}
          {row ? 'Save changes' : 'Set it up'}
        </Button>
      </FieldGroup>
    </form>
  )
}
