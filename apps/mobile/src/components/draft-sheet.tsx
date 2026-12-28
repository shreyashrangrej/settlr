import { api } from '@settlr/backend/convex/_generated/api'
import { CATEGORIES, CURRENCIES, type Category, type Currency } from '@settlr/shared/schemas'
import { useMutation } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import { useEffect, useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'

import { AmountBox } from '@/components/amount-box'
import { Button } from '@/components/button'
import { Chip, ChipRow, Field } from '@/components/controls'
import { DateField } from '@/components/date-field'
import { categoryIcon, Icons } from '@/components/icons'
import { Sheet, SheetTitle, toast } from '@/components/overlay'
import { Text } from '@/components/text'
import { errorText } from '@/lib/actions'
import { categoryLook } from '@/lib/category'
import { currencySymbol, localIsoDate } from '@/lib/format'
import { usePrefs } from '@/lib/prefs'

export type InboxItem = FunctionReturnType<typeof api.inbox.list>[number]

/** What a forwarded email says, to check and change before it's added. */
export function DraftSheet({ open, onClose, item }: { open: boolean; onClose: () => void; item: InboxItem | null }) {
  const prefs = usePrefs()
  const accept = useMutation(api.inbox.accept)
  const [description, setDescription] = useState('')
  const [cents, setCents] = useState(0)
  const [currency, setCurrency] = useState<Currency>(prefs.currency)
  const [category, setCategory] = useState<Category>('other')
  const [date, setDate] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open || !item) return
    setDescription(item.draft?.description ?? item.subject)
    setCents(item.draft?.amountCents ?? 0)
    setCurrency(item.draft?.currency ?? prefs.currency)
    setCategory(item.draft?.category ?? 'other')
    setDate(item.draft?.date ?? localIsoDate())
    setError(null)
    // Starts from the draft each time it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  async function add() {
    if (!description.trim()) return setError('Say what it was for.')
    if (cents <= 0) return setError('Enter how much it was.')
    if (!date) return setError('Pick the day it was paid.')
    setBusy(true)
    try {
      await accept({ itemId: item!.id, description: description.trim(), amountCents: cents, currency, category, date })
      toast(`Added ${description.trim()}`)
      onClose()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet open={open} onClose={onClose} label="Check and add">
      <SheetTitle kicker={item?.from}>Check and add</SheetTitle>
      <ScrollView style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
        <Field label="Description" value={description} onChangeText={setDescription} maxLength={80} />
        <View style={styles.row}>
          <Text weight={700} size={15} style={styles.flex}>
            Amount
          </Text>
          <AmountBox currency={currency} cents={cents} onChange={setCents} label="Amount" />
        </View>
        <ChipRow style={styles.bleed}>
          {CURRENCIES.map((c) => (
            <Chip key={c} tone={c === currency ? 'on' : 'neutral'} selected={c === currency} onPress={() => setCurrency(c)}>
              {`${currencySymbol(c)} ${c}`}
            </Chip>
          ))}
        </ChipRow>
        <ChipRow style={styles.bleed}>
          {CATEGORIES.map((c) => {
            const look = categoryLook({ category: c, customCategory: null })
            return (
              <Chip key={c} icon={categoryIcon(look.icon)} tone={c === category ? 'on' : 'neutral'} selected={c === category} onPress={() => setCategory(c)}>
                {look.name}
              </Chip>
            )
          })}
        </ChipRow>
        <DateField label="Date" value={date} onChange={setDate} />
        {error ? (
          <Text weight={700} size={14} color="owe" accessibilityRole="alert">
            {error}
          </Text>
        ) : null}
      </ScrollView>
      <View style={styles.actions}>
        <Button wide icon={Icons.check} loading={busy} onPress={add}>
          Add to personal
        </Button>
      </View>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { paddingHorizontal: 20, paddingTop: 16, gap: 16 },
  bleed: { marginHorizontal: -20 },
  row: { flexDirection: 'row', alignItems: 'center' },
  actions: { paddingHorizontal: 16, paddingTop: 18 },
})
