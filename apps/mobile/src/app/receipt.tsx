import { api } from '@settlr/backend/convex/_generated/api'
import { useQuery } from 'convex/react'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import * as WebBrowser from 'expo-web-browser'
import { useState } from 'react'
import { ActivityIndicator, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { Button, IconButton } from '@/components/button'
import { Icons } from '@/components/icons'
import { toast } from '@/components/overlay'
import { Sub, Text } from '@/components/text'
import { CategoryTile } from '@/components/tiles'
import { ZoomImage } from '@/components/zoom-image'
import { useRun } from '@/lib/actions'
import { shareDownload } from '@/lib/files'
import { localIsoDate, money, shortDate } from '@/lib/format'
import { dark } from '@/theme'

type Params = { kind: 'group' | 'friend' | 'personal'; id: string; parent?: string; date?: string }

/** An expense's receipt, full screen on black. PDFs open in the browser. */
export default function ReceiptScreen() {
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const params = useLocalSearchParams<Params>()
  const receipt = useQuery(api.receipts.forExpense, { source: params.kind, expenseId: params.id })
  const { pending, run } = useRun()
  const [failed, setFailed] = useState(false)

  function change() {
    router.replace({ pathname: '/add', params: { edit: params.id, kind: params.kind, parent: params.parent ?? '', date: params.date ?? '', receipt: '1' } })
  }

  return (
    <View style={[styles.page, { paddingTop: insets.top + 4, paddingBottom: insets.bottom + 12 }]}>
      <StatusBar style="light" />
      <View style={styles.top}>
        <IconButton icon={Icons.x} label="Close" color={dark.text} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        <Text accessibilityRole="header" weight={800} size={18} color={dark.text} style={styles.flex}>
          Receipt
        </Text>
        {receipt ? (
          <IconButton
            icon={Icons.share}
            label="Share or save the receipt"
            color={dark.text}
            disabled={pending}
            onPress={() => run(() => shareDownload(receipt.url, receipt.fileName, receipt.contentType))}
          />
        ) : null}
      </View>
      <View style={styles.flex}>
        {receipt === undefined ? (
          <View style={styles.center}>
            <ActivityIndicator color={dark.text} size="large" />
          </View>
        ) : receipt === null || failed ? (
          <View style={styles.center}>
            <Text weight={700} color={dark.text}>
              {failed ? 'This photo couldn’t be shown.' : 'There’s no receipt here any more.'}
            </Text>
          </View>
        ) : receipt.isPdf ? (
          <View style={styles.center}>
            <Icons.file color={dark.muted} size={56} />
            <Text weight={700} color={dark.text} align="center">
              {receipt.fileName}
            </Text>
            <Button
              icon={Icons.out}
              onPress={() => WebBrowser.openBrowserAsync(receipt.url).catch(() => toast('Couldn’t open the PDF', { tone: 'bad' }))}
              colors={{ bg: dark.accent, fg: dark.onAccent }}
            >
              Open the PDF
            </Button>
          </View>
        ) : (
          <ZoomImage uri={receipt.url} label={`Receipt for ${receipt.expense.description}`} onError={() => setFailed(true)} />
        )}
      </View>
      {receipt ? (
        <View style={[styles.panel, { backgroundColor: dark.surface }]}>
          <View style={styles.row}>
            <CategoryTile category={receipt.expense.category} customCategory={receipt.expense.customCategory} size={40} radius={13} />
            <View style={styles.flex}>
              <Text weight={700} size={15.5} color={dark.text} numberOfLines={1}>
                {receipt.expense.description}
              </Text>
              <Sub color={dark.muted}>{shortDate(receipt.expense.date, localIsoDate())}</Sub>
            </View>
            <Text weight={800} size={15.5} tabular color={dark.text}>
              {money(receipt.expense.amountCents, receipt.expense.currency)}
            </Text>
          </View>
          <Button wide size="md" icon={Icons.pen} onPress={change} colors={{ bg: dark.surface2, fg: dark.text }}>
            Replace or remove
          </Button>
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  // Black whatever the theme, so the paper stands out.
  page: { flex: 1, backgroundColor: '#050507' },
  flex: { flex: 1, minWidth: 0 },
  top: { flexDirection: 'row', alignItems: 'center', height: 60, paddingHorizontal: 8, gap: 4 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, paddingHorizontal: 32 },
  panel: { marginHorizontal: 12, borderRadius: 28, padding: 16, gap: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
})
