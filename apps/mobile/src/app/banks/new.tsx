import { api } from '@settlr/backend/convex/_generated/api'
import { BANK_NAME_MAX, bankAccountForm, parseBalanceToCents } from '@settlr/shared/banks'
import { CURRENCIES, type Currency } from '@settlr/shared/schemas'
import { useMutation, useQuery } from 'convex/react'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'

import { Button } from '@/components/button'
import { Chip, ChipRow, Field } from '@/components/controls'
import { Icons } from '@/components/icons'
import { Sheet } from '@/components/overlay'
import { Label, Sub, Text } from '@/components/text'
import { Tile } from '@/components/tiles'
import { useRun } from '@/lib/actions'
import { bankLabel } from '@/lib/banks'
import { currencySymbol } from '@/lib/format'
import { centsToAmount } from '@/lib/keypad'
import { usePrefs } from '@/lib/prefs'

type Errors = { name?: string; last4?: string; balance?: string }

/** Add a bank account, or with `id` edit one: its name, last digits and balance. */
export default function BankAccountSheet() {
  const router = useRouter()
  const prefs = usePrefs()
  const { id } = useLocalSearchParams<{ id?: string }>()
  const banks = useQuery(api.banks.mine, id ? {} : 'skip')
  const create = useMutation(api.banks.create)
  const update = useMutation(api.banks.update)
  const { pending, run } = useRun()
  const [open, setOpen] = useState(true)
  const [name, setName] = useState('')
  const [last4, setLast4] = useState('')
  const [currency, setCurrency] = useState<Currency>(prefs.currency)
  const [balance, setBalance] = useState('')
  const [errors, setErrors] = useState<Errors>({})
  const existing = id ? banks?.find((b) => b.id === id) : undefined
  // Editing an account that isn't there (yet): there's nothing to save to.
  const missing = Boolean(id) && !existing

  // Editing: start from what the account has, once it's loaded.
  const startedAt = useRef<string | null>(null)
  useEffect(() => {
    if (startedAt.current !== null || !existing) return
    const cents = existing.balanceCents
    startedAt.current = `${cents < 0 ? '-' : ''}${centsToAmount(Math.abs(cents))}`
    setName(existing.name)
    setLast4(existing.last4 ?? '')
    setCurrency(existing.currency)
    setBalance(startedAt.current)
  }, [existing])

  const after = useRef<(() => void) | undefined>(undefined)
  function close(then?: () => void) {
    after.current = then
    setOpen(false)
  }
  function closed() {
    router.back()
    after.current?.()
  }

  async function submit() {
    if (missing) return
    const balanceCents = parseBalanceToCents(balance)
    const parsed = bankAccountForm.safeParse({ name, last4, currency, balanceCents: balanceCents ?? 0 })
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      const field = issue?.path[0] === 'last4' ? 'last4' : issue?.path[0] === 'balanceCents' ? 'balance' : 'name'
      return setErrors({ [field]: issue?.message })
    }
    if (balanceCents === null) return setErrors({ balance: 'Enter the balance as an amount, like 12500.' })
    setErrors({})
    const bank = { name: parsed.data.name, last4: parsed.data.last4 || undefined }
    if (existing) {
      // Only a new balance: something may have come off it meanwhile.
      const changed = balance === startedAt.current ? undefined : balanceCents
      const done = await run(() => update({ bankId: existing.id, ...bank, balanceCents: changed }), 'Saved')
      if (done !== undefined) close()
      return
    }
    const newId = await run(
      () => create({ ...bank, currency, balanceCents }),
      `Added ${bankLabel({ name: bank.name, last4: bank.last4 ?? null })}`,
    )
    if (newId) close(() => router.push(`/banks/${newId}`))
  }

  const title = id ? 'Edit bank account' : 'Add a bank account'
  return (
    <Sheet open={open} onClose={() => close()} onClosed={closed} label={title}>
      <ScrollView keyboardShouldPersistTaps="handled" style={styles.shrink}>
        <View style={styles.head}>
          <Tile hue="blue" size={56} radius={18} icon={Icons.bank} iconSize={26} />
          <View style={styles.grow}>
            <Text accessibilityRole="header" display weight={700} size={26} lineHeight={32}>
              {title}
            </Text>
            <Sub>What you pay from it by UPI comes off its balance.</Sub>
          </View>
        </View>
        <View style={styles.form}>
          <Field
            label="Bank name"
            value={name}
            onChangeText={(t) => {
              setName(t)
              setErrors({})
            }}
            placeholder="HDFC"
            autoFocus={!id}
            autoCapitalize="words"
            maxLength={BANK_NAME_MAX}
            error={errors.name}
          />
          <Field
            label="Last 4 digits (optional)"
            value={last4}
            onChangeText={(t) => {
              setLast4(t.replace(/\D/g, '').slice(0, 4))
              setErrors({})
            }}
            placeholder="1234"
            keyboardType="number-pad"
            maxLength={4}
            error={errors.last4}
          />
          <Field
            label={id ? `Balance (${currency})` : 'Balance now'}
            value={balance}
            onChangeText={(t) => {
              setBalance(t)
              setErrors({})
            }}
            placeholder="12500"
            // Unlike the decimal pad this has a minus, for an overdrawn account.
            keyboardType="numeric"
            error={errors.balance}
            onSubmitEditing={submit}
          />
        </View>
        {id ? null : (
          <>
            <Label style={styles.label}>Currency</Label>
            <ChipRow>
              {CURRENCIES.map((c) => (
                <Chip key={c} tone={c === currency ? 'on' : 'neutral'} selected={c === currency} onPress={() => setCurrency(c)}>
                  {`${currencySymbol(c)} ${c}`}
                </Chip>
              ))}
            </ChipRow>
          </>
        )}
        {missing && banks ? (
          <Text weight={700} size={13.5} color="owe" align="center" style={{ paddingTop: 16 }} accessibilityRole="alert">
            This bank account was removed.
          </Text>
        ) : null}
        <View style={styles.actions}>
          <Button wide icon={id ? Icons.check : Icons.plus} onPress={submit} loading={pending} disabled={missing} style={{ height: 56 }}>
            {id ? 'Save' : 'Add bank'}
          </Button>
        </View>
      </ScrollView>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  shrink: { flexShrink: 1 },
  grow: { flex: 1, minWidth: 0 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingTop: 10 },
  form: { paddingHorizontal: 20, paddingTop: 16, gap: 14 },
  label: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 8 },
  actions: { paddingHorizontal: 16, paddingTop: 20 },
})
