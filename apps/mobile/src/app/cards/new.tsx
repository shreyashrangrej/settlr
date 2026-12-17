import { api } from '@settlr/backend/convex/_generated/api'
import type { Id } from '@settlr/backend/convex/_generated/dataModel'
import { creditCardForm, ordinal } from '@settlr/shared/cards'
import { CURRENCIES, type Currency } from '@settlr/shared/schemas'
import { useMutation, useQuery } from 'convex/react'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { Keyboard, Pressable, ScrollView, StyleSheet, View } from 'react-native'

import { Button } from '@/components/button'
import { Chip, ChipRow, Field } from '@/components/controls'
import { Icons } from '@/components/icons'
import { Sheet } from '@/components/overlay'
import { ripple } from '@/components/ripple'
import { Label, Sub, Text } from '@/components/text'
import { Tile } from '@/components/tiles'
import { useRun } from '@/lib/actions'
import { cardLabel, limitFromText } from '@/lib/cards'
import { currencySymbol } from '@/lib/format'
import { centsToAmount } from '@/lib/keypad'
import { usePrefs } from '@/lib/prefs'
import { useColors } from '@/theme'

type Errors = { name?: string; last4?: string; limit?: string }

/**
 * Add a credit card, or with `id` edit one: its name, last digits, the day
 * its bill is generated, the day it's due, currency and limit.
 */
export default function CreditCardSheet() {
  const router = useRouter()
  const prefs = usePrefs()
  const { id } = useLocalSearchParams<{ id?: string }>()
  const cards = useQuery(api.creditCards.mine, id ? {} : 'skip')
  const create = useMutation(api.creditCards.create)
  const update = useMutation(api.creditCards.update)
  const { pending, run } = useRun()
  const [open, setOpen] = useState(true)
  const [name, setName] = useState('')
  const [last4, setLast4] = useState('')
  const [statementDay, setStatementDay] = useState(15)
  const [dueDay, setDueDay] = useState(5)
  const [currency, setCurrency] = useState<Currency>(prefs.currency)
  const [limit, setLimit] = useState('')
  // Which day's grid is open.
  const [picking, setPicking] = useState<'statement' | 'due' | null>(null)
  const [errors, setErrors] = useState<Errors>({})
  const existing = id ? cards?.find((c) => c.id === id) : undefined
  // Editing a card that isn't there (yet): there's nothing to save to.
  const missing = Boolean(id) && !existing

  // Editing: start from what the card has, once it's loaded.
  const loaded = useRef(false)
  useEffect(() => {
    if (loaded.current || !existing) return
    loaded.current = true
    setName(existing.name)
    setLast4(existing.last4 ?? '')
    setStatementDay(existing.statementDay)
    setDueDay(existing.dueDay)
    setCurrency(existing.currency)
    setLimit(existing.limitCents ? centsToAmount(existing.limitCents) : '')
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
    const limitCents = limitFromText(limit)
    if (limitCents !== null && Number.isNaN(limitCents)) return setErrors({ limit: 'Enter the limit as an amount, or leave it empty.' })
    const parsed = creditCardForm.safeParse({ name, last4, statementDay, dueDay, currency, limitCents })
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      const field = issue?.path[0] === 'last4' ? 'last4' : issue?.path[0] === 'limitCents' ? 'limit' : 'name'
      return setErrors({ [field]: issue?.message })
    }
    setErrors({})
    const card = { ...parsed.data, last4: parsed.data.last4 || undefined }
    if (existing) {
      const done = await run(() => update({ cardId: existing.id, ...card }), 'Saved')
      if (done !== undefined) close()
      return
    }
    const newId = await run(() => create(card), `Added ${cardLabel({ name: card.name, last4: card.last4 ?? null })}`)
    if (newId) close(() => router.push(`/cards/${newId as Id<'creditCards'>}`))
  }

  function pick(which: 'statement' | 'due') {
    Keyboard.dismiss()
    setPicking((current) => (current === which ? null : which))
  }

  const title = id ? 'Edit card' : 'Add a credit card'
  return (
    <Sheet open={open} onClose={() => close()} onClosed={closed} label={title}>
      <ScrollView keyboardShouldPersistTaps="handled" style={styles.shrink}>
        <View style={styles.head}>
          <Tile hue="violet" size={56} radius={18} icon={Icons.card} iconSize={26} />
          <View style={styles.grow}>
            <Text accessibilityRole="header" display weight={700} size={26} lineHeight={32}>
              {title}
            </Text>
            <Sub>What you pay with it adds up to its next bill.</Sub>
          </View>
        </View>
        <View style={styles.form}>
          <Field
            label="Card name"
            value={name}
            onChangeText={(t) => {
              setName(t)
              setErrors({})
            }}
            placeholder="HDFC Regalia"
            autoFocus={!id}
            autoCapitalize="words"
            maxLength={40}
            error={errors.name}
          />
          <Field
            label="Last 4 digits (optional)"
            value={last4}
            onChangeText={(t) => {
              setLast4(t.replace(/\D/g, '').slice(0, 4))
              setErrors({})
            }}
            placeholder="4242"
            keyboardType="number-pad"
            maxLength={4}
            error={errors.last4}
          />
        </View>
        <DayField
          label="Bill generated on"
          day={statementDay}
          open={picking === 'statement'}
          onToggle={() => pick('statement')}
          onChange={(d) => {
            setStatementDay(d)
            setPicking(null)
          }}
        />
        <DayField
          label="Payment due on"
          day={dueDay}
          open={picking === 'due'}
          onToggle={() => pick('due')}
          onChange={(d) => {
            setDueDay(d)
            setPicking(null)
          }}
        />
        <Label style={styles.label}>Currency</Label>
        <ChipRow>
          {CURRENCIES.map((c) => (
            <Chip key={c} tone={c === currency ? 'on' : 'neutral'} selected={c === currency} onPress={() => setCurrency(c)}>
              {`${currencySymbol(c)} ${c}`}
            </Chip>
          ))}
        </ChipRow>
        <View style={styles.form}>
          <Field
            label="Credit limit (optional)"
            value={limit}
            onChangeText={(t) => {
              setLimit(t)
              setErrors({})
            }}
            placeholder="200000"
            keyboardType="decimal-pad"
            error={errors.limit}
            onSubmitEditing={submit}
          />
        </View>
        {missing && cards ? (
          <Text weight={700} size={13.5} color="owe" align="center" style={{ paddingTop: 16 }} accessibilityRole="alert">
            This card was removed.
          </Text>
        ) : null}
        <View style={styles.actions}>
          <Button wide icon={id ? Icons.check : Icons.plus} onPress={submit} loading={pending} disabled={missing} style={{ height: 56 }}>
            {id ? 'Save' : 'Add card'}
          </Button>
        </View>
      </ScrollView>
    </Sheet>
  )
}

const DAYS = Array.from({ length: 31 }, (_, i) => i + 1)

/** A day of the month ("The 15th"): tapping it opens a grid of days to pick from. */
function DayField({
  label,
  day,
  open,
  onToggle,
  onChange,
}: {
  label: string
  day: number
  open: boolean
  onToggle: () => void
  onChange: (day: number) => void
}) {
  const colors = useColors()
  return (
    <View style={[styles.day, { backgroundColor: colors.surface2 }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: the ${ordinal(day)}`}
        accessibilityState={{ expanded: open }}
        onPress={onToggle}
        android_ripple={ripple(colors.text)}
        style={styles.dayHead}
      >
        <View style={styles.grow}>
          <Text weight={700} size={13} color="muted">
            {label}
          </Text>
          <Text weight={800} size={17}>
            {`The ${ordinal(day)}`}
          </Text>
        </View>
        <View style={open && styles.flip}>
          <Icons.chevD color={colors.muted} size={18} />
        </View>
      </Pressable>
      {open ? (
        <View style={styles.days}>
          {DAYS.map((d) => {
            const on = d === day
            return (
              <Pressable
                key={d}
                accessibilityRole="button"
                accessibilityLabel={ordinal(d)}
                accessibilityState={{ selected: on }}
                onPress={() => onChange(d)}
                android_ripple={ripple(colors.accentInk)}
                style={[styles.dayCell, on && { backgroundColor: colors.accent }]}
              >
                <Text weight={700} size={15} tabular color={on ? colors.onAccent : colors.text}>
                  {d}
                </Text>
              </Pressable>
            )
          })}
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  shrink: { flexShrink: 1 },
  grow: { flex: 1, minWidth: 0 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingTop: 10 },
  form: { paddingHorizontal: 20, paddingTop: 16, gap: 14 },
  day: { marginHorizontal: 20, marginTop: 14, borderRadius: 16, overflow: 'hidden' },
  dayHead: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 14 },
  flip: { transform: [{ rotate: '180deg' }] },
  days: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 8, paddingBottom: 8 },
  dayCell: { width: '14.28%', height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 14, overflow: 'hidden' },
  label: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 8 },
  actions: { paddingHorizontal: 16, paddingTop: 20 },
})
