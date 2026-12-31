import { api } from '@settlr/backend/convex/_generated/api'
import type { Id } from '@settlr/backend/convex/_generated/dataModel'
import type { Currency } from '@settlr/shared/schemas'
import { useQuery } from 'convex/react'
import { useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'

import { Chip } from '@/components/controls'
import { Icons } from '@/components/icons'
import { Label } from '@/components/text'
import { balanceText, bankLabel, bankToSend, payable, pickedBank, type Bank } from '@/lib/banks'
import type { PaymentMethod } from '@/lib/payment-method'

/**
 * Which of your bank accounts a UPI payment came from: the accounts to
 * offer (`banks`, none when someone else paid), the one picked, and what to
 * send as `bankAccountId`.
 */
export function useBankChoice(
  initial: string | null,
  { method, youPaid, currencies }: { method: PaymentMethod | null; youPaid: boolean; currencies: Array<Currency> },
) {
  const all = useQuery(api.banks.mine)
  const [bankId, setBankId] = useState(initial)
  const choice = { youPaid, method, bankId, banks: payable(all, currencies) }
  return {
    all,
    banks: (youPaid && choice.banks) || [],
    bank: pickedBank(choice),
    bankId,
    setBankId,
    bankAccountId: bankToSend(choice) as Id<'bankAccounts'> | null | undefined,
  }
}

/**
 * The accounts as a row of chips with their balances, under a payment's UPI
 * chip; tapping the picked one clears it. `gutter` is the padding of what
 * it's in, which the row scrolls through.
 */
export function BankChips({
  banks,
  value,
  onChange,
  gutter,
  center = false,
}: {
  banks: ReadonlyArray<Bank>
  value: Bank | null
  onChange: (id: string | null) => void
  gutter: number
  center?: boolean
}) {
  if (banks.length === 0) return null
  return (
    <View style={[styles.wrap, center && { alignItems: 'center' }]}>
      <Label>From which bank?</Label>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        style={{ alignSelf: 'stretch', flexGrow: 0, marginHorizontal: -gutter }}
        contentContainerStyle={[styles.chips, { paddingHorizontal: gutter }, center && styles.centered]}
      >
        {banks.map((b) => {
          const on = value?.id === b.id
          return (
            <Chip
              key={b.id}
              tone={on ? 'on' : 'neutral'}
              icon={on ? Icons.check : Icons.bank}
              selected={on}
              accessibilityLabel={`From ${bankLabel(b)}`}
              onPress={() => onChange(on ? null : b.id)}
            >
              {`${bankLabel(b)} · ${balanceText(b.balanceCents, b.currency)}`}
            </Chip>
          )
        })}
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  chips: { gap: 8 },
  centered: { flexGrow: 1, justifyContent: 'center' },
})
