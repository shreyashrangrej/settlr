import { api } from '@settlr/backend/convex/_generated/api'
import type { Id } from '@settlr/backend/convex/_generated/dataModel'
import type { FunctionReturnType } from 'convex/server'
import { useAction, useMutation, useQuery } from 'convex/react'
import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native'

import { Button } from '@/components/button'
import { Icons } from '@/components/icons'
import { Sheet, SheetTitle } from '@/components/overlay'
import { UpgradeButton } from '@/components/pro'
import { Card, Row, Rows } from '@/components/surfaces'
import { Sub, Text } from '@/components/text'
import { Tile } from '@/components/tiles'
import { errorText } from '@/lib/actions'
import { categoryLook } from '@/lib/category'
import { money, shortDate } from '@/lib/format'
import { chooseFile, choosePhoto, takePhoto, uploadFile } from '@/lib/receipt'
import { fileProblem, Problem, type PickedFile, type Receipt } from '@/lib/receipt-file'
import { useColors } from '@/theme'

/** What reading a receipt found, for the form to fill in. */
export type Scanned = FunctionReturnType<typeof api.scan.receipt>

/**
 * An expense's receipt: take a photo, pick one or a file, then have it read
 * to fill the form in. Uploaded as soon as it's picked, and attached when
 * the expense is saved.
 */
export function ReceiptSheet({
  open,
  onClose,
  value,
  onChange,
  onFill,
  onFillItems,
  today,
}: {
  open: boolean
  onClose: () => void
  value: Receipt | null
  onChange: (value: Receipt | null) => void
  onFill: (scanned: Scanned) => void
  /** In a group: the bill's lines too, to split by. */
  onFillItems?: (scanned: Scanned) => void
  today: string
}) {
  const colors = useColors()
  const makeUrl = useMutation(api.receipts.generateUploadUrl)
  const create = useMutation(api.receipts.create)
  const discard = useMutation(api.receipts.discard)
  const scan = useAction(api.scan.receipt)
  const plan = useQuery(api.billing.status, open ? {} : 'skip')
  const [busy, setBusy] = useState<'upload' | 'scan' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [scanned, setScanned] = useState<{ receiptId: string; found: Scanned } | null>(null)
  // The latest, for work that ends after the sheet has moved on.
  const current = useRef(value)
  current.current = value
  useEffect(() => {
    if (open) setError(null)
  }, [open])

  const found = value && scanned?.receiptId === value.id ? scanned.found : null
  const scansLeft = plan && !plan.pro ? freeLeft(plan.limits.scansPerMonth, plan.usage.scans) : null

  // A new upload isn't on any expense yet, so it can go right away.
  function release(receipt: Receipt | null) {
    if (receipt?.fresh) discard({ receiptId: receipt.id as Id<'receipts'> }).catch(() => {})
  }

  async function pick(from: () => Promise<PickedFile | null>) {
    setError(null)
    try {
      const file = await from()
      if (!file) return
      const problem = fileProblem(file)
      if (problem) throw new Problem(problem)
      setBusy('upload')
      const storageId = (await uploadFile(await makeUrl({}), file)) as Id<'_storage'>
      const made = await create({ storageId, fileName: file.name })
      if (made.error !== null) throw new Problem(made.error)
      release(current.current)
      onChange({ id: made.receiptId, name: file.name, fresh: true, image: file.type.startsWith('image/') })
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(null)
    }
  }

  async function read() {
    if (!value) return
    setError(null)
    setBusy('scan')
    try {
      const result = await scan({ receiptId: value.id as Id<'receipts'> })
      setScanned({ receiptId: value.id, found: result })
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(null)
    }
  }

  const sources = [
    // A browser on a computer has no camera app to open.
    ...(Platform.OS === 'web' ? [] : [{ icon: Icons.cam, title: 'Take a photo', sub: 'Of the whole bill, lying flat', from: takePhoto }]),
    { icon: Icons.image, title: 'Choose a photo', sub: 'From your gallery', from: choosePhoto },
    { icon: Icons.file, title: 'Pick a file', sub: 'A PDF or an image, up to 10 MB', from: chooseFile },
  ]

  return (
    <Sheet open={open} onClose={onClose} label="Receipt">
      <SheetTitle kicker={found ? 'From your receipt' : 'It stays with the expense'}>{found ? 'Here’s what it says' : 'Receipt'}</SheetTitle>
      {busy ? (
        <View style={styles.busy} accessibilityLiveRegion="polite">
          <ActivityIndicator color={colors.accent} size="large" />
          <Text weight={700}>{busy === 'upload' ? 'Uploading…' : 'Reading the receipt…'}</Text>
        </View>
      ) : found ? (
        <Found scanned={found} today={today} />
      ) : value ? (
        <Card style={{ marginHorizontal: 16, marginTop: 16, backgroundColor: colors.surface2 }}>
          <Row
            leading={<Tile bg={colors.surface} icon={value.image ? Icons.image : Icons.file} />}
            title={value.name ?? 'Receipt'}
            subtitle={value.fresh ? 'Attached when you save' : 'On this expense'}
            end={<Icons.check color={colors.owed} size={20} />}
          />
        </Card>
      ) : (
        <View style={{ paddingTop: 10 }}>
          <Rows>
            {sources.map((s) => (
              <Row key={s.title} minHeight={64} leading={<Tile hue="violet" icon={s.icon} />} title={s.title} subtitle={s.sub} accessibilityLabel={s.title} onPress={() => pick(s.from)} />
            ))}
          </Rows>
        </View>
      )}
      {error ? (
        <View style={{ paddingHorizontal: 20, paddingTop: 12, gap: 10 }}>
          <Text weight={700} size={13.5} color="owe" accessibilityRole="alert">
            {error}
          </Text>
          <UpgradeButton message={error} onPress={onClose} />
        </View>
      ) : null}
      {!busy && value ? (
        <View style={styles.actions}>
          {found ? (
            <>
              <Button
                wide
                icon={Icons.check}
                onPress={() => {
                  onFill(found)
                  onClose()
                }}
              >
                Fill in the expense
              </Button>
              {onFillItems && found.items?.length ? (
                <Button
                  wide
                  variant="tonal"
                  icon={Icons.split}
                  onPress={() => {
                    onClose()
                    onFillItems(found)
                  }}
                >
                  Fill in and split by item
                </Button>
              ) : null}
            </>
          ) : value.image ? (
            <Button wide icon={Icons.scan} onPress={read}>
              Read it and fill in
            </Button>
          ) : null}
          {found ? null : (
            <View style={styles.pair}>
              <Button variant="neutral" icon={Icons.cam} style={styles.flex} onPress={() => pick(Platform.OS === 'web' ? choosePhoto : takePhoto)}>
                Replace
              </Button>
              <Button
                variant="dangerTonal"
                icon={Icons.trash}
                style={styles.flex}
                onPress={() => {
                  release(value)
                  onChange(null)
                }}
              >
                Remove
              </Button>
            </View>
          )}
          <Sub align="center" style={{ paddingTop: 2 }}>
            {[
              'The receipt stays attached.',
              scansLeft === null || !value.image ? '' : `${scansLeft} of ${plan!.limits.scansPerMonth} free scans left this month.`,
            ]
              .filter(Boolean)
              .join(' ')}
          </Sub>
        </View>
      ) : null}
    </Sheet>
  )
}

/** Free uses left of `max` in a 30-day window that may be over by now. */
function freeLeft(max: number, used: { count: number; resetsAt: number } | null) {
  if (!used || used.resetsAt <= Date.now()) return max
  return Math.max(0, max - used.count)
}

function Found({ scanned, today }: { scanned: Scanned; today: string }) {
  const colors = useColors()
  // The group's or your currency isn't known to be the receipt's.
  const amount = (cents: number) => (scanned.currency ? money(cents, scanned.currency) : (cents / 100).toFixed(2))
  const items = scanned.items ?? []
  const facts = [
    scanned.date ? shortDate(scanned.date, today) : null,
    scanned.category ? categoryLook({ category: scanned.category }).name : null,
    items.length ? `${items.length} ${items.length === 1 ? 'line' : 'lines'}` : null,
  ].filter(Boolean)
  return (
    <>
      <View style={styles.found}>
        <View style={styles.paper}>
          {[60, 100, 80, 95, 70, 88, 50].map((w, i) => (
            <View key={i} style={{ height: i === 0 ? 5 : 3, width: `${w}%`, borderRadius: 2, backgroundColor: i === 0 ? '#C9C6BC' : '#DEDBD2' }} />
          ))}
        </View>
        <View style={styles.flex}>
          <Text weight={700} size={18} numberOfLines={1}>
            {scanned.description}
          </Text>
          <Text display weight={800} size={32} lineHeight={38} tabular>
            {scanned.amountCents ? amount(scanned.amountCents) : 'No total found'}
          </Text>
          <Sub>{facts.join(' · ')}</Sub>
        </View>
      </View>
      {items.length > 0 ? (
        <View style={[styles.lines, { backgroundColor: colors.surface2 }]}>
          {items.slice(0, items.length > 5 ? 4 : 5).map((item, i) => (
            <Line key={i} name={item.name} amount={amount(item.amountCents)} />
          ))}
          {items.length > 5 ? (
            <Line name={`${items.length - 4} more lines`} amount={amount(items.slice(4).reduce((sum, item) => sum + item.amountCents, 0))} />
          ) : null}
          {scanned.extraCents ? <Line faint name="Tax, tip and service" amount={amount(scanned.extraCents)} /> : null}
        </View>
      ) : null}
    </>
  )
}

function Line({ name, amount, faint }: { name: string; amount: string; faint?: boolean }) {
  return (
    <View style={styles.line}>
      <Text weight={600} size={14} numberOfLines={1} color={faint ? 'muted' : 'text'} style={styles.flex}>
        {name}
      </Text>
      <Text weight={600} size={14} tabular color={faint ? 'muted' : 'text'}>
        {amount}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  busy: { alignItems: 'center', gap: 14, paddingVertical: 40 },
  actions: { paddingHorizontal: 16, paddingTop: 16, gap: 10 },
  pair: { flexDirection: 'row', gap: 10 },
  found: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 20, paddingTop: 16 },
  paper: { width: 74, height: 96, borderRadius: 10, backgroundColor: '#FBFAF6', borderWidth: 1, borderColor: 'rgba(0,0,0,0.1)', paddingVertical: 12, paddingHorizontal: 9, gap: 6 },
  lines: { marginHorizontal: 16, marginTop: 16, borderRadius: 22, paddingVertical: 8 },
  line: { flexDirection: 'row', gap: 12, paddingVertical: 7, paddingHorizontal: 16 },
})
