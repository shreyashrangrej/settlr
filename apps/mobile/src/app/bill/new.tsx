import { api } from '@settlr/backend/convex/_generated/api'
import type { Id } from '@settlr/backend/convex/_generated/dataModel'
import { useMutation, useQuery } from 'convex/react'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { KeyboardAvoidingView } from 'react-native-keyboard-controller'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { Button, IconButton } from '@/components/button'
import { Chip, ChipRow, Field } from '@/components/controls'
import { Icons } from '@/components/icons'
import { SheetPage } from '@/components/overlay'
import { StatusBarScrim, TopBar } from '@/components/screen'
import { Sub, Text } from '@/components/text'
import { Avatar } from '@/components/tiles'
import { errorText } from '@/lib/actions'
import { billArgs, billProblem, type DraftItem } from '@/lib/bill'
import { guessCategory } from '@/lib/category'
import { currencySymbol, firstName, localIsoDate, money } from '@/lib/format'
import { cleanAmount } from '@/lib/keypad'
import { fonts, useColors } from '@/theme'

/**
 * Split a bill item by item: type its lines (and tax or tip), then share a
 * link. Everyone at the table taps what they had, on their own phone,
 * signed in or not; once every item is claimed it's saved as the expense.
 */
export default function NewBillScreen() {
  return (
    <SheetPage>
      <NewBillForm />
    </SheetPage>
  )
}

function NewBillForm() {
  const colors = useColors()
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const { groupId = '' } = useLocalSearchParams<{ groupId: string }>()
  const group = useQuery(api.groups.get, { groupId })
  const create = useMutation(api.bills.create)
  const [description, setDescription] = useState('')
  const [payer, setPayer] = useState<string | null>(null)
  const [items, setItems] = useState<Array<DraftItem>>([{ name: '', amount: '' }])
  const [extra, setExtra] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (group && !payer) setPayer(group.meMemberId)
  }, [group, payer])

  const currency = group?.currency ?? 'INR'
  const { totalCents } = billArgs(items, extra)
  const setItem = (i: number, patch: Partial<DraftItem>) => setItems((all) => all.map((item, j) => (j === i ? { ...item, ...patch } : item)))

  async function share() {
    if (!group || !payer) return
    const problem = billProblem(description, items, extra)
    if (problem) return setError(problem)
    setError(null)
    setPending(true)
    try {
      const { items: lines, extraCents } = billArgs(items, extra)
      const { token } = await create({
        groupId: group.id as Id<'groups'>,
        description: description.trim(),
        paidBy: payer,
        category: guessCategory(description) ?? 'food',
        date: localIsoDate(),
        items: lines,
        extraCents,
      })
      router.replace(`/bill/${token}`)
    } catch (err) {
      setError(errorText(err))
      setPending(false)
    }
  }

  return (
    <KeyboardAvoidingView behavior="padding" style={[styles.flex, { backgroundColor: colors.surface }]}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingTop: insets.top + 4, paddingBottom: 20 }}>
        <TopBar close title="Split a bill" />
        <Sub style={styles.pad}>
          {group ? `In ${group.name}. ` : ''}Type the bill’s items, then share the link: everyone taps what they had on their own phone.
        </Sub>
        <View style={[styles.pad, { marginTop: 16 }]}>
          <Field label="What was it?" value={description} onChangeText={setDescription} placeholder="Dinner at Thalassa" maxLength={80} />
        </View>

        <Text weight={700} size={13} color="muted" style={styles.label}>
          Paid by
        </Text>
        <ChipRow>
          {(group?.members ?? []).map((m) => (
            <Chip
              key={m.id}
              tone={payer === m.id ? 'on' : 'neutral'}
              selected={payer === m.id}
              leading={<Avatar id={m.id} name={m.name} me={m.id === group?.meMemberId} size="xs" />}
              onPress={() => setPayer(m.id)}
              accessibilityLabel={`Paid by ${m.id === group?.meMemberId ? 'you' : m.name}`}
            >
              {m.id === group?.meMemberId ? 'You' : firstName(m.name)}
            </Chip>
          ))}
        </ChipRow>

        <Text weight={700} size={13} color="muted" style={styles.label}>
          Items
        </Text>
        <View style={[styles.pad, { gap: 8 }]}>
          {items.map((item, i) => (
            <View key={i} style={[styles.item, { backgroundColor: colors.surface2 }]}>
              <TextInput
                accessibilityLabel={`Item ${i + 1}`}
                value={item.name}
                onChangeText={(name) => setItem(i, { name })}
                placeholder="Item"
                placeholderTextColor={colors.faint}
                selectionColor={colors.accent}
                maxLength={60}
                style={[styles.itemName, { color: colors.text }]}
              />
              <Text weight={700} size={15} color="faint">
                {currencySymbol(currency)}
              </Text>
              <TextInput
                accessibilityLabel={`Price of item ${i + 1}`}
                value={item.amount}
                onChangeText={(t) => setItem(i, { amount: cleanAmount(t) })}
                keyboardType="decimal-pad"
                placeholder="0"
                placeholderTextColor={colors.faint}
                selectionColor={colors.accent}
                style={[styles.itemPrice, { color: colors.text }]}
              />
              <IconButton
                icon={Icons.x}
                label={`Remove item ${i + 1}`}
                size={34}
                iconSize={16}
                color={colors.faint}
                disabled={items.length === 1}
                onPress={() => setItems((all) => all.filter((_, j) => j !== i))}
              />
            </View>
          ))}
          <Button variant="neutral" size="md" icon={Icons.plus} onPress={() => setItems((all) => [...all, { name: '', amount: '' }])} disabled={items.length >= 50}>
            Add item
          </Button>
        </View>

        <View style={[styles.pad, { marginTop: 16 }]}>
          <Field
            label="Tax, tip and service"
            hint="Shared by what each person had."
            value={extra}
            onChangeText={(t) => setExtra(cleanAmount(t))}
            keyboardType="decimal-pad"
            placeholder="0"
          />
        </View>
        {error ? (
          <Text weight={700} size={14} color="owe" style={[styles.pad, { marginTop: 14 }]} accessibilityRole="alert">
            {error}
          </Text>
        ) : null}
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: insets.bottom + 14 }]}>
        <Button wide icon={Icons.send} onPress={share} loading={pending} disabled={!group} style={{ height: 56 }}>
          {totalCents > 0 ? `Share the ${money(totalCents, currency)} bill` : 'Share the bill'}
        </Button>
      </View>
      <StatusBarScrim color={colors.surface} />
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pad: { paddingHorizontal: 20 },
  label: { paddingHorizontal: 20, paddingTop: 22, paddingBottom: 10 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 52, borderRadius: 16, paddingLeft: 14, paddingRight: 4 },
  itemName: { flex: 1, minWidth: 0, fontFamily: fonts.sans[600], fontSize: 15.5 },
  itemPrice: { width: 84, textAlign: 'right', fontFamily: fonts.sans[800], fontSize: 15.5 },
  footer: { paddingHorizontal: 16, paddingTop: 12 },
})
