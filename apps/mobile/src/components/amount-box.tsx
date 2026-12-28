import type { Currency } from '@settlr/shared/schemas'
import { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { Text, TextInput } from '@/components/text'
import { currencySymbol } from '@/lib/format'
import { amountCents, centsToAmount, cleanAmount } from '@/lib/keypad'
import { fonts, useColors } from '@/theme'

type BoxProps = {
  value: number
  onChange: (value: number) => void
  label: string
  /** Takes a minus too (a discount). */
  signed?: boolean
  before?: string
  after?: string
  width?: number
  bg?: string
  /** The most it takes, in hundredths. */
  max?: number
}

/** A small field for a number with two decimals, held as hundredths. */
function HundredthsBox({ value, onChange, label, signed = false, before, after, width = 128, bg, max }: BoxProps) {
  const colors = useColors()
  const show = (n: number) => (n ? `${n < 0 ? '-' : ''}${centsToAmount(Math.abs(n))}` : '')
  const read = (text: string) => (text.startsWith('-') ? -1 : 1) * amountCents(text.replace('-', ''))
  const [text, setText] = useState(show(value))
  useEffect(() => {
    if (read(text) !== value) setText(show(value))
    // Only when the value changes from outside.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])
  return (
    <View style={[styles.box, { width, backgroundColor: bg ?? colors.surface2 }]}>
      {before ? (
        <Text weight={700} size={16} color="faint">
          {before}
        </Text>
      ) : null}
      <TextInput
        accessibilityLabel={label}
        value={text}
        onChangeText={(typed) => {
          const minus = signed && /^\s*[-−]/.test(typed) ? '-' : ''
          const clean = minus + cleanAmount(typed)
          const next = read(clean)
          if (max !== undefined && next > max) return
          setText(clean)
          onChange(next)
        }}
        // The number pad has no minus on many phones.
        keyboardType={signed ? 'numbers-and-punctuation' : 'decimal-pad'}
        placeholder="0"
        placeholderTextColor={colors.faint}
        selectionColor={colors.accent}
        selectTextOnFocus
        style={[styles.input, { color: colors.text }]}
      />
      {after ? (
        <Text weight={700} size={16} color="faint">
          {after}
        </Text>
      ) : null}
    </View>
  )
}

/** A small money field: "₹ 1,240". */
export function AmountBox({ currency, cents, onChange, label, signed, bg }: { currency: Currency; cents: number; onChange: (cents: number) => void; label: string; signed?: boolean; bg?: string }) {
  return <HundredthsBox value={cents} onChange={onChange} label={label} signed={signed} bg={bg} before={currencySymbol(currency)} />
}

/** A percentage, held as basis points (33.33% is 3333). */
export function PercentBox({ bps, onChange, label }: { bps: number; onChange: (bps: number) => void; label: string }) {
  return <HundredthsBox value={bps} onChange={onChange} label={label} after="%" width={104} max={10_000} />
}

const styles = StyleSheet.create({
  box: { height: 44, borderRadius: 14, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12 },
  input: { flex: 1, minWidth: 0, textAlign: 'right', fontFamily: fonts.sans[800], fontSize: 16, padding: 0 },
})
