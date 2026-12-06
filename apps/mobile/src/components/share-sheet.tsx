import { whatsappLink } from '@settlr/shared/share'
import * as Clipboard from 'expo-clipboard'
import * as Linking from 'expo-linking'
import { Share, StyleSheet, TextInput, View } from 'react-native'

import { Button } from '@/components/button'
import { Icons } from '@/components/icons'
import { Sheet, SheetTitle, toast } from '@/components/overlay'
import { Sub, Text } from '@/components/text'
import { fonts, useColors } from '@/theme'

/**
 * A message to send outside Settlr: editable, then sent on WhatsApp (its
 * own share link, so any chat), through Android's share sheet, or copied.
 * `text` is null while it's being made (e.g. a pay link being created).
 */
export function ShareSheet({
  open,
  onClose,
  title,
  kicker,
  hint,
  text,
  onChangeText,
  error,
}: {
  open: boolean
  onClose: () => void
  title: string
  kicker?: string
  hint?: string
  text: string | null
  onChangeText: (text: string) => void
  error?: string | null
}) {
  const colors = useColors()
  return (
    <Sheet open={open} onClose={onClose} label={title}>
      <SheetTitle kicker={kicker}>{title}</SheetTitle>
      <View style={styles.body}>
        {hint ? <Sub>{hint}</Sub> : null}
        {error ? (
          <Text weight={700} size={14} color="owe" accessibilityRole="alert">
            {error}
          </Text>
        ) : text === null ? (
          <Sub>Making the link…</Sub>
        ) : (
          <>
            <TextInput
              accessibilityLabel="Message"
              value={text}
              onChangeText={onChangeText}
              multiline
              selectionColor={colors.accent}
              style={[styles.message, { backgroundColor: colors.surface2, color: colors.text }]}
            />
            <Button
              wide
              icon={Icons.send}
              onPress={() => {
                onClose()
                void Linking.openURL(whatsappLink(text))
              }}
            >
              Send on WhatsApp
            </Button>
            <View style={styles.row}>
              <Button
                variant="neutral"
                icon={Icons.out}
                style={styles.grow}
                onPress={() => {
                  onClose()
                  void Share.share({ message: text }).catch(() => undefined)
                }}
              >
                Share
              </Button>
              <Button
                variant="neutral"
                icon={Icons.copy}
                style={styles.grow}
                onPress={async () => {
                  await Clipboard.setStringAsync(text)
                  toast('Message copied')
                }}
              >
                Copy
              </Button>
            </View>
          </>
        )}
      </View>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 8, gap: 12 },
  message: { minHeight: 110, borderRadius: 18, padding: 14, fontFamily: fonts.sans[600], fontSize: 15, textAlignVertical: 'top' },
  row: { flexDirection: 'row', gap: 8 },
  grow: { flex: 1 },
})
