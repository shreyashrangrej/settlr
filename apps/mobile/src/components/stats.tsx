import { StyleSheet, View } from 'react-native'

import { Label, Text } from '@/components/text'
import { cardShadow, useColors, useIsDark } from '@/theme'

/** Two to four figures side by side: "Total spent ₹38,600", "Expenses 14". */
export function Stats({ items }: { items: Array<{ label: string; value: string }> }) {
  const colors = useColors()
  const isDark = useIsDark()
  return (
    <View style={styles.row}>
      {items.map((s) => (
        <View key={s.label} style={[styles.stat, { backgroundColor: colors.surface }, cardShadow(isDark)]} accessible accessibilityLabel={`${s.label}: ${s.value}`}>
          <Label numberOfLines={1}>{s.label}</Label>
          <Text weight={800} size={items.length > 3 ? 14.5 : 16} lineHeight={22} tabular numberOfLines={1} adjustsFontSizeToFit>
            {s.value}
          </Text>
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8, marginHorizontal: 16, marginTop: 10 },
  stat: { flex: 1, minWidth: 0, borderRadius: 18, paddingVertical: 11, paddingHorizontal: 12, gap: 1 },
})
