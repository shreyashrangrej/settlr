import { api } from '@settlr/backend/convex/_generated/api'
import { CURRENCIES, type Currency } from '@settlr/shared/schemas'
import { MAX_ITEMS, type SplitItem } from '@settlr/shared/split'
import { useAction, useQuery } from 'convex/react'
import { useEffect, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'

import { AmountBox } from '@/components/amount-box'
import { Button, IconButton } from '@/components/button'
import { Checkbox, Chip, ChipRow, Field } from '@/components/controls'
import { Icons } from '@/components/icons'
import { Sheet, SheetTitle } from '@/components/overlay'
import { ripple } from '@/components/ripple'
import { Card, Row } from '@/components/surfaces'
import { Label, Sub, Text, TextInput } from '@/components/text'
import { Avatar, Tile } from '@/components/tiles'
import { errorText } from '@/lib/actions'
import { converted, itemsProblem, itemsTotal, type PaidIn } from '@/lib/expense-form'
import { currencySymbol, firstName, money, shortDate } from '@/lib/format'
import { amountCents, centsToAmount, cleanAmount } from '@/lib/keypad'
import { nextDate, REPEAT_LABELS, type Repeat } from '@/lib/repeat'
import { addTags, MAX_TAGS } from '@/lib/tags'
import { fonts, useColors } from '@/theme'

// What Add expense opens from its second row of chips: repeating, tags,
// another currency, and the bill's lines one by one.

/** "How often?": never, or every week, month or year from the expense's date. */
export function RepeatSheet({
  open,
  onClose,
  value,
  onChange,
  date,
  today,
  kicker,
  leavesOut,
  always = false,
}: {
  open: boolean
  onClose: () => void
  value: Repeat
  onChange: (value: Repeat) => void
  date: string
  today: string
  kicker: string
  /** Something on this expense that repeats won't carry, e.g. "The receipt". */
  leavesOut: string | null
  /** Editing one that repeats: "Doesn't repeat" isn't offered (that's Stop). */
  always?: boolean
}) {
  const colors = useColors()
  return (
    <Sheet open={open} onClose={onClose} label="How often?">
      <SheetTitle kicker={kicker}>How often?</SheetTitle>
      <View style={{ paddingTop: 10, paddingHorizontal: 4 }}>
        {(['never', 'weekly', 'monthly', 'yearly'] as const).filter((r) => !always || r !== 'never').map((r) => {
          const on = r === value
          return (
            <Row
              key={r}
              minHeight={60}
              style={on ? { backgroundColor: colors.accentSoft, borderRadius: 18, marginHorizontal: 6, paddingHorizontal: 10 } : undefined}
              leading={<Tile hue={r === 'never' ? 'gray' : 'violet'} size={40} radius={13} icon={r === 'never' ? Icons.x : Icons.repeat} />}
              title={REPEAT_LABELS[r]}
              subtitle={r === 'never' ? 'Just this once' : `Then on ${shortDate(nextDate(date, r), today)}`}
              accessibilityLabel={REPEAT_LABELS[r]}
              end={<Checkbox checked={on} />}
              onPress={() => onChange(r)}
            />
          )
        })}
      </View>
      <Note>
        {`Settlr adds it for you on each date, with the same split. Pause or stop it any time in Spending → Recurring.${leavesOut ? ` ${leavesOut} won’t be copied.` : ''}`}
      </Note>
      <View style={styles.actions}>
        <Button wide onPress={onClose}>
          Done
        </Button>
      </View>
    </Sheet>
  )
}

/** Up to five tags, typed or picked from the ones used lately. */
export function TagsSheet({
  open,
  onClose,
  tags,
  onChange,
  months,
  kicker,
}: {
  open: boolean
  onClose: () => void
  tags: Array<string>
  onChange: (tags: Array<string>) => void
  /** Months ("2026-11") whose tags to offer. */
  months: [string, string]
  kicker: string
}) {
  const colors = useColors()
  const [typed, setTyped] = useState('')
  const base = { q: '', category: 'all', source: 'all', tag: '', sort: 'date', order: 'desc', limit: 1 } as const
  const recent = useQuery(api.expenses.month, open ? { ...base, month: months[0] } : 'skip')
  const before = useQuery(api.expenses.month, open ? { ...base, month: months[1] } : 'skip')
  const used = [...new Set([...(recent?.tags ?? []), ...(before?.tags ?? [])])].filter((t) => !tags.includes(t))
  const full = tags.length >= MAX_TAGS

  function commit(text = typed) {
    onChange(addTags(tags, text))
    setTyped('')
  }
  return (
    <Sheet
      open={open}
      onClose={() => {
        // Closing keeps a tag that's typed but not added yet.
        if (typed.trim()) commit()
        onClose()
      }}
      label="Tags"
    >
      <SheetTitle kicker={kicker}>Tags</SheetTitle>
      <View style={styles.body}>
        {tags.length > 0 ? (
          <View style={styles.wrap}>
            {tags.map((t) => (
              <Chip key={t} tone="accent" icon={Icons.hash} iconRight={Icons.x} onPress={() => onChange(tags.filter((x) => x !== t))} accessibilityLabel={`Remove ${t}`}>
                {t}
              </Chip>
            ))}
          </View>
        ) : null}
        <Field
          label="Add a tag"
          icon={Icons.hash}
          value={typed}
          editable={!full}
          placeholder={full ? 'That’s all five' : 'goa-trip'}
          autoCapitalize="none"
          maxLength={60}
          returnKeyType="done"
          submitBehavior="submit"
          onChangeText={(t) => (t.endsWith(',') ? commit(t) : setTyped(t))}
          onSubmitEditing={() => commit()}
          hint={`Up to ${MAX_TAGS}. Filter by them in Spending.`}
          right={typed.trim() ? <IconButton icon={Icons.plus} label="Add tag" size={38} iconSize={18} onPress={() => commit()} /> : null}
        />
        {used.length > 0 && !full ? (
          <>
            <Text weight={700} size={13} color="muted" style={{ paddingTop: 6 }}>
              Used lately
            </Text>
            <View style={styles.wrap}>
              {used.slice(0, 12).map((t) => (
                <Chip key={t} icon={Icons.hash} onPress={() => onChange(addTags(tags, t))} accessibilityLabel={`Add ${t}`}>
                  {t}
                </Chip>
              ))}
            </View>
          </>
        ) : null}
      </View>
      <View style={[styles.actions, { borderColor: colors.line }]}>
        <Button
          wide
          onPress={() => {
            if (typed.trim()) commit()
            onClose()
          }}
        >
          Done
        </Button>
      </View>
    </Sheet>
  )
}

/** A group expense paid in another currency: what was paid and the rate. */
export function PaidInSheet({
  open,
  onClose,
  value,
  onChange,
  currency,
  groupName,
  date,
  today,
  amountCents: typedCents,
}: {
  open: boolean
  onClose: () => void
  value: PaidIn | null
  onChange: (value: PaidIn | null) => void
  /** The group's. */
  currency: Currency
  groupName: string
  date: string
  today: string
  /** What's on the keypad, to start from. */
  amountCents: number
}) {
  const colors = useColors()
  const getRate = useAction(api.fx.rate)
  const [from, setFrom] = useState<Currency>(currency)
  const [amount, setAmount] = useState('')
  const [rate, setRate] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setFrom(value?.currency ?? (currency === 'USD' ? 'EUR' : 'USD'))
    setAmount(value ? centsToAmount(value.amountCents) : typedCents > 0 ? centsToAmount(typedCents) : '')
    setRate(value ? String(value.rate) : '')
    setError(null)
    // Starts from what's there each time it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const rateValue = Number(rate)
  const paid = { currency: from, amountCents: amountCents(amount), rate: rateValue }
  const ok = paid.amountCents > 0 && Number.isFinite(rateValue) && rateValue > 0
  const total = ok ? converted(paid) : 0

  async function fetchRate() {
    setBusy(true)
    setError(null)
    try {
      const result = await getRate({ from, to: currency, date })
      setRate(String(Number(result.rate.toFixed(6))))
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet open={open} onClose={onClose} label="Paid in another currency">
      <SheetTitle kicker={`${groupName} is in ${currency}`}>Paid in another currency</SheetTitle>
      <ChipRow style={{ marginTop: 14 }}>
        {CURRENCIES.filter((c) => c !== currency).map((c) => (
          <Chip
            key={c}
            tone={c === from ? 'on' : 'neutral'}
            selected={c === from}
            onPress={() => {
              if (c === from) return
              setFrom(c)
              // The rate was for the other one.
              setRate('')
            }}
          >
            {`${currencySymbol(c)} ${c}`}
          </Chip>
        ))}
      </ChipRow>
      <View style={styles.body}>
        <Field label={`Amount paid in ${from}`} value={amount} onChangeText={(t) => setAmount(cleanAmount(t))} keyboardType="decimal-pad" placeholder="0" />
        <Field
          label={`1 ${from} in ${currency}, on ${shortDate(date, today)}`}
          value={rate}
          onChangeText={(t) => setRate(cleanAmount(t))}
          keyboardType="decimal-pad"
          placeholder="0"
          error={error}
          hint="Get rate fetches the day’s rate. You can type your bank’s instead."
          right={
            <Button size="sm" variant="tonal" icon={Icons.globe} onPress={fetchRate} loading={busy}>
              Get rate
            </Button>
          }
        />
        <View style={[styles.result, { backgroundColor: colors.accentSoft }]}>
          <Icons.swap color={colors.accentInk} size={20} />
          <Text weight={700} size={14} lineHeight={19} color="accentInk" style={styles.flex}>
            This is what gets split in {groupName}
          </Text>
          <Text display weight={800} size={24} tabular>
            {money(total, currency)}
          </Text>
        </View>
      </View>
      <View style={[styles.actions, styles.pair]}>
        <Button
          variant="neutral"
          style={styles.flex}
          onPress={() => {
            onChange(null)
            onClose()
          }}
        >
          {`Pay in ${currency}`}
        </Button>
        <Button
          icon={Icons.check}
          style={styles.flex}
          disabled={!ok}
          onPress={() => {
            onChange(paid)
            onClose()
          }}
        >
          {ok ? `Use ${money(paid.amountCents, from)}` : `Use ${from}`}
        </Button>
      </View>
    </Sheet>
  )
}

export type Bill = { items: Array<SplitItem>; extraCents: number }

/** "Who had what": the bill's lines, each with the people who shared it. */
export function ItemsSheet({
  open,
  onClose,
  bill,
  onDone,
  members,
  meId,
  currency,
  onScan,
}: {
  open: boolean
  onClose: () => void
  bill: Bill
  onDone: (bill: Bill) => void
  members: Array<{ id: string; name: string }>
  meId: string
  currency: Currency
  /** Opens the receipt sheet, to read the lines off a photo. */
  onScan?: () => void
}) {
  const colors = useColors()
  const everyone = members.map((m) => m.id)
  const [items, setItems] = useState(bill.items)
  const [extra, setExtra] = useState(bill.extraCents)
  useEffect(() => {
    if (!open) return
    setItems(bill.items.length ? bill.items : [{ name: '', amountCents: 0, memberIds: everyone }])
    setExtra(bill.extraCents)
    // Starts from what's there each time it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const problem = itemsProblem(items, extra)
  const total = itemsTotal(items, extra)
  const change = (index: number, patch: Partial<SplitItem>) => setItems((all) => all.map((item, i) => (i === index ? { ...item, ...patch } : item)))
  const nameOf = (id: string) => (id === meId ? 'You' : firstName(members.find((m) => m.id === id)?.name ?? ''))

  return (
    <Sheet open={open} onClose={onClose} height={0.94} label="Who had what">
      <View style={styles.titleRow}>
        <View style={styles.flex}>
          <SheetTitle>Who had what</SheetTitle>
        </View>
        {onScan ? (
          <Chip tone="accent" icon={Icons.scan} height={40} onPress={onScan} style={{ marginRight: 16 }}>
            Scan receipt
          </Chip>
        ) : null}
      </View>
      <Sub style={{ paddingHorizontal: 20, paddingTop: 4, paddingBottom: 10 }}>
        Tap the people who had each line. Tax and service follow what each person had.
      </Sub>
      <ScrollView style={styles.flex} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 16, gap: 10 }}>
        {items.map((item, index) => (
          <View key={index} style={[styles.item, { backgroundColor: colors.surface2 }]}>
            <View style={styles.itemTop}>
              <TextInput
                accessibilityLabel={`Line ${index + 1}`}
                value={item.name}
                onChangeText={(name) => change(index, { name })}
                placeholder={`Line ${index + 1}`}
                placeholderTextColor={colors.faint}
                selectionColor={colors.accent}
                maxLength={60}
                style={[styles.itemName, { color: colors.text }]}
              />
              <AmountBox bg={colors.surface} currency={currency} cents={item.amountCents} label={`Price of line ${index + 1}`} onChange={(cents) => change(index, { amountCents: cents })} />
              {items.length > 1 ? (
                <IconButton icon={Icons.x} label={`Remove line ${index + 1}`} size={36} iconSize={16} color={colors.faint} onPress={() => setItems((all) => all.filter((_, i) => i !== index))} />
              ) : null}
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 6 }}>
              {members.map((m) => {
                const on = item.memberIds.includes(m.id)
                return (
                  <Pressable
                    key={m.id}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                    aria-checked={on}
                    accessibilityLabel={`${nameOf(m.id)} had line ${index + 1}`}
                    onPress={() =>
                      change(index, {
                        memberIds: on ? item.memberIds.filter((id) => id !== m.id) : everyone.filter((id) => id === m.id || item.memberIds.includes(id)),
                      })
                    }
                    android_ripple={ripple(colors.accentInk, { borderless: true, radius: 22 })}
                    style={[styles.person, { borderColor: on ? colors.accent : 'transparent', opacity: on ? 1 : 0.4 }]}
                  >
                    <Avatar id={m.id} name={m.name} me={m.id === meId} size="sm" />
                  </Pressable>
                )
              })}
            </ScrollView>
            <Label>
              {item.memberIds.length === 0
                ? 'Nobody yet'
                : item.memberIds.length === 1
                  ? nameOf(item.memberIds[0]!)
                  : `${money(Math.floor(item.amountCents / item.memberIds.length), currency)} each · ${item.memberIds.length} people`}
            </Label>
          </View>
        ))}
        {items.length < MAX_ITEMS ? (
          <Button variant="outline" icon={Icons.plus} onPress={() => setItems((all) => [...all, { name: '', amountCents: 0, memberIds: everyone }])}>
            Add a line
          </Button>
        ) : null}
        <Card style={{ backgroundColor: colors.surface2 }}>
          <Row
            minHeight={62}
            leading={<Tile size={38} radius={12} bg={colors.surface} icon={Icons.percent} />}
            title="Tax, tip and service"
            subtitle="Minus for a discount"
            end={
              <AmountBox bg={colors.surface} currency={currency} cents={extra} signed label="Tax, tip and service" onChange={setExtra} />
            }
          />
        </Card>
      </ScrollView>
      <View style={styles.actions}>
        {problem ? (
          <Text weight={600} size={13} color="muted" align="center" style={{ paddingBottom: 8 }}>
            {problem}
          </Text>
        ) : null}
        <Button
          wide
          icon={Icons.check}
          disabled={problem !== null}
          onPress={() => {
            onDone({ items, extraCents: extra })
            onClose()
          }}
        >
          {`Use this split · ${money(Math.max(0, total), currency)}`}
        </Button>
      </View>
    </Sheet>
  )
}

/** A quiet explanation in a tinted box. */
export function Note({ children }: { children: string }) {
  const colors = useColors()
  return (
    <View style={[styles.note, { backgroundColor: colors.surface2 }]}>
      <Icons.help color={colors.muted} size={18} />
      <Sub style={styles.flex}>{children}</Sub>
    </View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  body: { paddingHorizontal: 16, paddingTop: 16, gap: 12 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  actions: { paddingHorizontal: 16, paddingTop: 16 },
  pair: { flexDirection: 'row', gap: 10 },
  result: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 22, paddingVertical: 16, paddingHorizontal: 18 },
  titleRow: { flexDirection: 'row', alignItems: 'center' },
  item: { borderRadius: 22, padding: 12, gap: 10 },
  itemTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  itemName: { flex: 1, minWidth: 0, fontFamily: fonts.sans[700], fontSize: 15, paddingVertical: 8, paddingHorizontal: 4 },
  person: { borderWidth: 2, borderRadius: 20, padding: 2 },
  note: { marginHorizontal: 16, marginTop: 14, borderRadius: 20, paddingVertical: 13, paddingHorizontal: 16, flexDirection: 'row', gap: 10 },
})
