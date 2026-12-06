import { DateTimePickerAndroid } from '@react-native-community/datetimepicker'
import { useEffect, useState } from 'react'
import { Platform, StyleSheet, View } from 'react-native'

import { IconButton } from '@/components/button'
import { Chip, Field } from '@/components/controls'
import { Icons } from '@/components/icons'
import { Text } from '@/components/text'
import { localIsoDate, shortDate } from '@/lib/format'
import { useColors } from '@/theme'

const ISO = /^\d{4}-\d{2}-\d{2}$/

/**
 * A date that can be left empty: on Android a chip that opens the system
 * date picker; elsewhere (the web build the tests drive) a text field
 * taking YYYY-MM-DD.
 */
export function DateField({
  label,
  value,
  onChange,
  min,
  max,
  placeholder = 'Pick a day',
}: {
  label: string
  value: string | null
  onChange: (date: string | null) => void
  min?: string | null
  max?: string | null
  placeholder?: string
}) {
  const colors = useColors()
  const today = localIsoDate()
  if (Platform.OS !== 'android') return <TypedDate label={label} value={value} onChange={onChange} />

  function open() {
    DateTimePickerAndroid.open({
      value: new Date(`${value ?? min ?? today}T12:00:00`),
      mode: 'date',
      minimumDate: min ? new Date(`${min}T00:00:00`) : undefined,
      maximumDate: max ? new Date(`${max}T23:59:59`) : undefined,
      onChange: (event, picked) => {
        if (event.type === 'set' && picked) onChange(localIsoDate(picked))
      },
    })
  }
  return (
    <View style={styles.row}>
      <Text weight={700} size={13} color="muted" style={styles.label} numberOfLines={1}>
        {label}
      </Text>
      <Chip icon={Icons.cal} tone={value ? 'accent' : 'neutral'} onPress={open} accessibilityLabel={`${label}: ${value ?? 'not set'}`}>
        {value ? shortDate(value, today) : placeholder}
      </Chip>
      {value ? (
        <IconButton icon={Icons.x} label={`Clear ${label.toLowerCase()}`} size={36} iconSize={16} color={colors.faint} onPress={() => onChange(null)} />
      ) : (
        <View style={{ width: 36 }} />
      )}
    </View>
  )
}

function TypedDate({ label, value, onChange }: { label: string; value: string | null; onChange: (date: string | null) => void }) {
  const [text, setText] = useState(value ?? '')
  useEffect(() => {
    if ((value ?? '') !== text.trim()) setText(value ?? '')
    // Only when the value changes from outside.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])
  return (
    <Field
      label={label}
      value={text}
      placeholder="YYYY-MM-DD"
      onChangeText={(t) => {
        setText(t)
        if (!t.trim()) onChange(null)
        else if (ISO.test(t.trim())) onChange(t.trim())
      }}
    />
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  label: { flex: 1 },
})
