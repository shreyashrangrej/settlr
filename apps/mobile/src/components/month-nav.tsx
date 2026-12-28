import { shiftMonth } from '@settlr/shared/format'
import { StyleSheet, View } from 'react-native'

import { IconButton } from '@/components/button'
import { Icons } from '@/components/icons'
import { Text } from '@/components/text'
import { monthName } from '@/lib/format'
import { cardShadow, useColors, useIsDark } from '@/theme'

/** A month between two arrows, up to the current one. */
export function MonthNav({ month, today, onChange }: { month: string; today: string; onChange: (month: string) => void }) {
  const colors = useColors()
  const isDark = useIsDark()
  return (
    <View style={[styles.nav, { backgroundColor: colors.surface }, cardShadow(isDark)]}>
      <IconButton icon={Icons.chevL} label="Previous month" size={38} iconSize={18} onPress={() => onChange(shiftMonth(month, -1))} />
      <Text weight={800} size={15} numberOfLines={1} style={{ paddingHorizontal: 2 }}>
        {monthName(month, today)}
      </Text>
      <IconButton icon={Icons.chevR} label="Next month" size={38} iconSize={18} onPress={() => onChange(shiftMonth(month, 1))} disabled={month >= today.slice(0, 7)} />
    </View>
  )
}

const styles = StyleSheet.create({
  nav: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 2, height: 46, paddingHorizontal: 4, borderRadius: 999 },
})
