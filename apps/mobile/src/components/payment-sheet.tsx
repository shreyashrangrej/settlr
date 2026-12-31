import { api } from '@settlr/backend/convex/_generated/api'
import type { Id } from '@settlr/backend/convex/_generated/dataModel'
import type { Currency } from '@settlr/shared/schemas'
import { useMutation } from 'convex/react'
import { useEffect, useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'

import { AmountBox } from '@/components/amount-box'
import { BankChips, useBankChoice } from '@/components/bank-choice'
import { Button } from '@/components/button'
import { Chip, Field, Segmented } from '@/components/controls'
import { DateField } from '@/components/date-field'
import { Icons } from '@/components/icons'
import { confirm, Sheet, SheetTitle } from '@/components/overlay'
import { Sub, Text } from '@/components/text'
import { Badge } from '@/components/tiles'
import { errorText, useRun } from '@/lib/actions'
import { firstName, localIsoDate, money } from '@/lib/format'
import { PAYMENT_METHODS, methodName, type PaymentMethod } from '@/lib/payment-method'

export type FriendPayment = {
  id: Id<'friendEntries'>
  amountCents: number
  currency: Currency
  paidBy: 'me' | 'friend'
  date: string
  note?: string
  paymentMethod?: PaymentMethod | null
  /** The bank account of yours it came from. */
  bankAccountId?: string | null
  unconfirmed?: boolean
}

/** A payment with a friend: change any of it, or delete it. */
export function PaymentSheet({
  open,
  onClose,
  payment,
  friend,
}: {
  open: boolean
  onClose: () => void
  /** Kept by the caller while the sheet slides away. */
  payment: FriendPayment | null
  friend: { name: string; linked: boolean }
}) {
  const update = useMutation(api.friends.updatePayment)
  const remove = useMutation(api.friends.removeEntry)
  const { run, pending } = useRun()
  const [cents, setCents] = useState(0)
  const [paidBy, setPaidBy] = useState<'me' | 'friend'>('friend')
  const [date, setDate] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [method, setMethod] = useState<PaymentMethod | null>(null)
  const banks = useBankChoice(null, {
    method,
    youPaid: paidBy === 'me',
    currencies: payment ? [payment.currency] : [],
  })
  const [error, setError] = useState<string | null>(null)
  const first = firstName(friend.name)

  useEffect(() => {
    if (!open || !payment) return
    setCents(payment.amountCents)
    setPaidBy(payment.paidBy)
    setDate(payment.date)
    setNote(payment.note ?? '')
    setMethod(payment.paymentMethod ?? null)
    banks.setBankId(payment.bankAccountId ?? null)
    setError(null)
    // Starts from what's saved each time it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  if (!payment) return null
  const { currency } = payment
  const shown = money(payment.amountCents, currency)

  async function save() {
    if (cents <= 0) return setError('Enter how much was paid.')
    if (!date) return setError('Pick the day it was paid.')
    setError(null)
    try {
      await update({
        entryId: payment!.id,
        amountCents: cents,
        currency,
        paidBy,
        note: note.trim() || undefined,
        date,
        paymentMethod: method,
        bankAccountId: banks.bankAccountId,
      })
      onClose()
    } catch (err) {
      setError(errorText(err))
    }
  }

  async function del() {
    onClose()
    const ok = await confirm({
      title: 'Delete this payment?',
      body: `${shown} goes back on your balance with ${first}${friend.linked ? ', on both sides' : ''}. Payments don’t go to Trash.`,
      confirm: 'Delete',
      destructive: true,
    })
    if (ok) await run(() => remove({ entryId: payment!.id }), 'Payment deleted')
  }

  return (
    <Sheet open={open} onClose={onClose} label="Payment">
      <SheetTitle kicker="Payment">{payment.paidBy === 'me' ? `You paid ${first}` : `${first} paid you`}</SheetTitle>
      <ScrollView style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
        <View style={styles.row}>
          <Text weight={700} size={15} style={styles.flex}>
            Amount
          </Text>
          <AmountBox currency={currency} cents={cents} onChange={setCents} label="Amount paid" />
        </View>
        <Segmented
          label="Who paid"
          value={paidBy}
          onChange={setPaidBy}
          options={[
            { value: 'me', label: `You paid ${first}` },
            { value: 'friend', label: `${first} paid you` },
          ]}
        />
        <DateField label="Date" value={date} onChange={setDate} max={localIsoDate()} />
        <View style={styles.chips}>
          {PAYMENT_METHODS.map((m) => (
            <Chip
              key={m}
              tone={method === m ? 'on' : 'neutral'}
              icon={Icons[m === 'upi' ? 'phone' : m]}
              selected={method === m}
              accessibilityLabel={`Paid with ${methodName(m)}`}
              onPress={() => setMethod(method === m ? null : m)}
            >
              {m === 'card' ? 'Card' : methodName(m)}
            </Chip>
          ))}
        </View>
        {method === 'upi' ? <BankChips banks={banks.banks} value={banks.bank} onChange={banks.setBankId} gutter={20} /> : null}
        <Field label="Note" value={note} onChangeText={setNote} placeholder="Bank transfer, for rent…" maxLength={80} />
        {payment.unconfirmed ? (
          <Badge tone="warn" icon={Icons.clock}>
            Not confirmed yet
          </Badge>
        ) : null}
        {error ? (
          <Text weight={700} size={14} color="owe" accessibilityRole="alert">
            {error}
          </Text>
        ) : friend.linked ? (
          <Sub>{`${first} sees the change too. If you change the amount or who paid, the one who got it confirms it again.`}</Sub>
        ) : null}
      </ScrollView>
      <View style={styles.actions}>
        <Button variant="dangerTonal" icon={Icons.trash} onPress={del}>
          Delete
        </Button>
        <Button icon={Icons.check} style={styles.flex} loading={pending} onPress={save}>
          Save
        </Button>
      </View>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { paddingHorizontal: 20, paddingTop: 16, gap: 16 },
  row: { flexDirection: 'row', alignItems: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  actions: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingTop: 20 },
})
