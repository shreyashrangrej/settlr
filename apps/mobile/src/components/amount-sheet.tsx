import type { Currency } from '@settlr/shared/schemas'
import { useEffect, useState } from 'react'
import { View } from 'react-native'

import { Button } from '@/components/button'
import { Chip, ChipRow, Field } from '@/components/controls'
import { Sheet, SheetTitle } from '@/components/overlay'
import { Sub, Text } from '@/components/text'
import { currencySymbol, money } from '@/lib/format'
import { amountCents, centsToAmount, cleanAmount } from '@/lib/keypad'

/** A sheet that asks for one amount: a budget, a category's limit. */
export function AmountSheet({
  open,
  onClose,
  title,
  kicker,
  currency,
  initial,
  hint,
  note,
  ideas,
  busy = false,
  saveLabel = 'Save',
  removeLabel,
  onSave,
  onRemove,
}: {
  open: boolean
  onClose: () => void
  title: string
  kicker?: string
  currency: Currency
  initial: number | undefined
  hint?: string
  note?: string
  /** Amounts to pick with one tap. */
  ideas?: Array<number>
  busy?: boolean
  saveLabel?: string
  /** Shown when there's something to remove. */
  removeLabel?: string
  onSave: (cents: number) => void
  onRemove?: () => void
}) {
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (open) {
      setText(initial ? centsToAmount(initial) : '')
      setError(null)
    }
  }, [initial, open])
  return (
    <Sheet open={open} onClose={onClose} label={title}>
      <SheetTitle kicker={kicker}>{title}</SheetTitle>
      <View style={{ paddingHorizontal: 20, paddingTop: 16, gap: 14 }}>
        <Field
          label={`Amount in ${currency}`}
          value={text}
          onChangeText={(t) => {
            setText(cleanAmount(t))
            setError(null)
          }}
          keyboardType="decimal-pad"
          autoFocus
          placeholder="0"
          error={error}
          hint={hint}
          right={<Text weight={700} size={16} color="faint">{currencySymbol(currency)}</Text>}
        />
        {ideas ? (
          <ChipRow style={{ marginHorizontal: -20 }}>
            {ideas.map((cents) => (
              <Chip key={cents} tone={amountCents(text) === cents ? 'on' : 'neutral'} selected={amountCents(text) === cents} onPress={() => setText(centsToAmount(cents))}>
                {money(cents, currency)}
              </Chip>
            ))}
          </ChipRow>
        ) : null}
        {note ? <Sub>{note}</Sub> : null}
        <Button
          wide
          loading={busy}
          onPress={() => {
            const cents = amountCents(text)
            if (cents <= 0) return setError('Enter an amount more than zero.')
            onSave(cents)
          }}
        >
          {saveLabel}
        </Button>
        {removeLabel ? (
          <Button wide variant="neutral" onPress={onRemove}>
            {removeLabel}
          </Button>
        ) : null}
      </View>
    </Sheet>
  )
}
