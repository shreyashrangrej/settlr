import type { ReactElement, ReactNode } from 'react'
import { Animated, FlatList, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { StatusBarScrim, TAB_BAR_SPACE } from '@/components/screen'
import { DayHeading, RowDivider, useRise } from '@/components/surfaces'
import { listLines, type ListSection } from '@/lib/list'
import { cardShadow, useColors, useIsDark } from '@/theme'

/**
 * `Screen` for a page that ends in a long list: a group's expenses, a
 * friend's ledger, a month. It draws only the rows on screen and a little
 * around them, however long the list gets, where a `ScrollView` draws them
 * all. Rows look the same as in a `Card` with `Rows`: each section's are one
 * card, under its heading. `header` is the page above the list, `footer`
 * what comes after it ("Show more").
 */
export function ListScreen<T>({
  sections,
  keyOf,
  renderRow,
  header,
  footer,
  tab = false,
  contentStyle,
  riseIndex = 4,
}: {
  sections: Array<ListSection<T>>
  keyOf: (item: T) => string
  renderRow: (item: T) => ReactNode
  header: ReactElement
  footer?: ReactElement
  tab?: boolean
  contentStyle?: StyleProp<ViewStyle>
  /** When the rows rise in, as `<Rise index>`. Only once: rows scrolled to later are just there. */
  riseIndex?: number
}) {
  const colors = useColors()
  const isDark = useIsDark()
  const insets = useSafeAreaInsets()
  const rise = useRise(riseIndex)
  return (
    <View style={[styles.flex, { backgroundColor: colors.bg }]}>
      <FlatList
        data={listLines(sections, keyOf)}
        keyExtractor={(line) => line.key}
        renderItem={({ item: line }) => (
          <Animated.View style={rise}>
            {line.kind === 'heading' ? (
              <DayHeading>{line.title}</DayHeading>
            ) : (
              <View
                style={[
                  styles.row,
                  { backgroundColor: colors.surface },
                  line.first && styles.first,
                  // Only at the card's foot, or each row would shade the one above.
                  line.last && [styles.last, cardShadow(isDark)],
                ]}
              >
                {line.first ? null : <RowDivider />}
                {renderRow(line.item)}
              </View>
            )}
          </Animated.View>
        )}
        ListHeaderComponent={header}
        ListFooterComponent={footer}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          { paddingTop: insets.top + 4, paddingBottom: insets.bottom + (tab ? TAB_BAR_SPACE : 28) },
          contentStyle,
        ]}
        // About a screenful at first, then two screens either way.
        initialNumToRender={10}
        maxToRenderPerBatch={10}
        windowSize={5}
      />
      <StatusBarScrim color={colors.bg} />
    </View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { marginHorizontal: 16, overflow: 'hidden' },
  first: { borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  last: { borderBottomLeftRadius: 24, borderBottomRightRadius: 24 },
})
