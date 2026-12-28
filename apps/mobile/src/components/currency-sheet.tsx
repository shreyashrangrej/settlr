import { CURRENCIES, type Currency } from '@settlr/shared/schemas'
import { StyleSheet, View } from 'react-native'

import { Chip } from '@/components/controls'
import { Sheet, SheetTitle } from '@/components/overlay'
import { currencySymbol } from '@/lib/format'

/** Pick a currency; picking one closes it. */
export function CurrencySheet({ open, onClose, value, onPick }: { open: boolean; onClose: () => void; value: Currency; onPick: (currency: Currency) => void }) {
  return (
    <Sheet open={open} onClose={onClose} label="Currency">
      <SheetTitle>Currency</SheetTitle>
      <View style={styles.chips}>
        {CURRENCIES.map((c) => (
          <Chip
            key={c}
            tone={c === value ? 'on' : 'neutral'}
            selected={c === value}
            onPress={() => {
              onPick(c)
              onClose()
            }}
          >
            {`${currencySymbol(c)} ${c}`}
          </Chip>
        ))}
      </View>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8 },
})
