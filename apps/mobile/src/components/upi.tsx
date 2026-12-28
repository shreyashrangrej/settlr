import { api } from '@settlr/backend/convex/_generated/api'
import type { Id } from '@settlr/backend/convex/_generated/dataModel'
import { upiLink } from '@settlr/shared/upi'
import { useMutation } from 'convex/react'
import { useEffect, useMemo, useState } from 'react'
import { Share, StyleSheet, View } from 'react-native'
import Svg, { Path } from 'react-native-svg'

import { Button } from '@/components/button'
import { Field } from '@/components/controls'
import { Note } from '@/components/expense-sheets'
import { Icons } from '@/components/icons'
import { Sheet, SheetTitle, toast } from '@/components/overlay'
import { Sub, Text } from '@/components/text'
import { errorText } from '@/lib/actions'
import { firstName, money } from '@/lib/format'
import { qrPath } from '@/lib/qr'

/** "Show QR": the payment as a code for a UPI app on another phone. */
export function UpiQrSheet({
  open,
  onClose,
  upiId,
  name,
  amountCents,
  onRecord,
}: {
  open: boolean
  onClose: () => void
  upiId: string
  name: string
  amountCents: number
  onRecord: () => void
}) {
  const link = upiLink({ upiId, name, amountCents })
  const code = useMemo(() => (open ? qrPath(link) : null), [link, open])
  const [last, setLast] = useState(code)
  useEffect(() => {
    if (code) setLast(code)
  }, [code])
  // Still there while the sheet slides away.
  const shown = code ?? last
  return (
    <Sheet open={open} onClose={onClose} label="Scan to pay">
      <SheetTitle>Scan to pay</SheetTitle>
      <View style={styles.qr}>
        {/* White in dark mode too: scanners need the contrast and the margin. */}
        <View style={styles.paper} accessible accessibilityRole="image" accessibilityLabel={`UPI QR code to pay ${name} ${money(amountCents, 'INR')}`}>
          {shown ? (
            <Svg width={230} height={230} viewBox={`0 0 ${shown.size} ${shown.size}`}>
              <Path d={shown.path} fill="#121218" />
            </Svg>
          ) : null}
        </View>
        <Text display weight={800} size={36} lineHeight={42} tabular style={{ marginTop: 14 }}>
          {money(amountCents, 'INR')}
        </Text>
        <Sub size={14} align="center">{`to ${name} · ${upiId}`}</Sub>
      </View>
      <View style={styles.body}>
        <Note>Scan it with GPay, PhonePe or any UPI app on another phone. UPI apps don’t report back, so record the payment after.</Note>
        <View style={styles.pair}>
          <Button
            variant="neutral"
            icon={Icons.share}
            style={styles.flex}
            onPress={() => void Share.share({ message: `Pay ${name} ${money(amountCents, 'INR')} on UPI: ${upiId}\n${link}` }).catch(() => undefined)}
          >
            Share
          </Button>
          <Button icon={Icons.check} style={styles.flex} onPress={onRecord}>
            Record it
          </Button>
        </View>
      </View>
    </Sheet>
  )
}

/** Where to pay a friend who hasn't said so on Settlr themselves. */
export function UpiIdSheet({ open, onClose, friend }: { open: boolean; onClose: () => void; friend: { id: Id<'friends'>; name: string; ownUpiId: string | null } }) {
  const save = useMutation(api.friends.setUpi)
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const first = firstName(friend.name)
  useEffect(() => {
    if (!open) return
    setValue(friend.ownUpiId ?? '')
    setError(null)
    // Starts from what's saved each time it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  async function put(upiId: string | null) {
    setBusy(true)
    try {
      await save({ friendId: friend.id, upiId })
      toast(upiId ? 'UPI ID saved' : 'UPI ID removed')
      onClose()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet open={open} onClose={onClose} label={`${first}’s UPI ID`}>
      <SheetTitle kicker={`${first} hasn’t set one on Settlr`}>{`${first}’s UPI ID`}</SheetTitle>
      <View style={styles.body}>
        <Field
          label="UPI ID"
          value={value}
          onChangeText={(t) => {
            setValue(t)
            setError(null)
          }}
          placeholder="name@bank"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          autoFocus
          error={error}
          hint={`Filled in when you pay ${first}. Only you see it.`}
        />
        <View style={styles.pair}>
          {friend.ownUpiId ? (
            <Button variant="dangerTonal" icon={Icons.trash} disabled={busy} onPress={() => put(null)}>
              Remove
            </Button>
          ) : null}
          <Button icon={Icons.check} style={styles.flex} loading={busy} disabled={!value.trim()} onPress={() => put(value.trim())}>
            Save
          </Button>
        </View>
      </View>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  qr: { alignItems: 'center', paddingHorizontal: 20, paddingTop: 16 },
  paper: { backgroundColor: '#FFFFFF', padding: 22, borderRadius: 28 },
  body: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 4, gap: 14 },
  pair: { flexDirection: 'row', gap: 10 },
})
