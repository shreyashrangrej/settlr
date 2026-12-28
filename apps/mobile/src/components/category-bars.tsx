import type { Currency } from '@settlr/shared/schemas'
import { StyleSheet, View } from 'react-native'

import { Bar } from '@/components/surfaces'
import { Text } from '@/components/text'
import { categoryLook } from '@/lib/category'
import { money } from '@/lib/format'
import { useColors } from '@/theme'

type Slice = { key: string; cents: number } & Parameters<typeof categoryLook>[0]

/** Spending by category, largest first: a name, an amount and a bar each. */
export function CategoryBars({ slices, currency }: { slices: Array<Slice>; currency: Currency }) {
  const colors = useColors()
  const total = slices.reduce((sum, s) => sum + s.cents, 0) || 1
  return (
    <View style={{ gap: 12 }}>
      {slices.map((s) => {
        const look = categoryLook(s)
        const share = s.cents / total
        return (
          <View key={s.key} accessible accessibilityLabel={`${look.name}: ${money(s.cents, currency)}, ${Math.round(share * 100)}%`}>
            <View style={styles.line}>
              <Text weight={700} size={14} numberOfLines={1} style={{ flexShrink: 1 }}>
                {look.name}
              </Text>
              <Text weight={700} size={14} tabular>
                {money(s.cents, currency)}
                <Text weight={600} size={13} color="muted">{`  ${Math.round(share * 100)}%`}</Text>
              </Text>
            </View>
            <View style={{ marginTop: 5 }}>
              <Bar value={share} color={colors.hues[look.hue].fg} height={6} />
            </View>
          </View>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({ line: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 } })
