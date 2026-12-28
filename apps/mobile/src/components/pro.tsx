import { api } from '@settlr/backend/convex/_generated/api'
import { isProMessage } from '@settlr/shared/pro'
import { useQuery } from 'convex/react'
import { useRouter } from 'expo-router'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { StyleSheet, View } from 'react-native'

import { Button } from '@/components/button'
import { Icons, type IconComponent } from '@/components/icons'
import { Sheet } from '@/components/overlay'
import { Sub, Text } from '@/components/text'
import { Badge, Tile } from '@/components/tiles'
import { getPrefs, setPrefs } from '@/lib/prefs'

// Settlr Pro around the app. The backend decides what Pro covers
// (convex/lib/plan.ts); these only label it and lead to /pro.

/** The viewer's plan: `pro` is null while it loads, when nothing is held back. */
export function usePlan() {
  const plan = useQuery(api.billing.plan)
  return { pro: plan ? plan.pro : null }
}

export function ProBadge() {
  return (
    <Badge tone="accent" icon={Icons.spark}>
      Pro
    </Badge>
  )
}

type Pitch = { icon: IconComponent; title: string; body: string }

let pitch: Pitch | null = null
const listeners = new Set<() => void>()
function show(next: Pitch | null) {
  pitch = next
  listeners.forEach((l) => l())
}

/** What tapping a Pro feature shows on Free: what it does, and the way to /pro. */
export function pitchPro(next: Pitch) {
  show(next)
}

/** Rendered once, in the root layout. */
export function ProHost() {
  const router = useRouter()
  const { pro } = usePlan()
  // Pro has ended: back to the free look.
  useEffect(() => {
    if (pro !== false) return
    const { accent, tone, font } = getPrefs()
    if (accent !== 'violet' || tone !== 'cool' || font !== 'manrope') setPrefs({ accent: 'violet', tone: 'cool', font: 'manrope' })
  }, [pro])
  const current = useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => pitch,
  )
  // Kept while the sheet slides away.
  const [last, setLast] = useState<Pitch | null>(null)
  useEffect(() => {
    if (current) setLast(current)
  }, [current])
  const shown = current ?? last
  return (
    <Sheet open={current !== null} onClose={() => show(null)} label="Settlr Pro">
      {shown ? (
        <View style={styles.body}>
          <Tile hue="violet" size={64} radius={22} icon={shown.icon} iconSize={32} />
          <Text accessibilityRole="header" display weight={700} size={25} lineHeight={31} align="center" style={{ marginTop: 14 }}>
            {shown.title}
          </Text>
          <Sub size={15} lineHeight={21} align="center" style={{ marginTop: 8 }}>
            {shown.body}
          </Sub>
          <View style={styles.actions}>
            <Button
              wide
              icon={Icons.spark}
              onPress={() => {
                show(null)
                router.push('/pro')
              }}
            >
              See Settlr Pro
            </Button>
            <Button wide variant="neutral" onPress={() => show(null)}>
              Not now
            </Button>
          </View>
        </View>
      ) : null}
    </Sheet>
  )
}

/** Under a refusal: the way to Settlr Pro, when that's what's missing. */
export function UpgradeButton({ message, onPress }: { message: string; onPress?: () => void }) {
  const router = useRouter()
  if (!isProMessage(message)) return null
  return (
    <Button
      size="md"
      variant="tonal"
      icon={Icons.spark}
      style={{ alignSelf: 'flex-start' }}
      onPress={() => {
        onPress?.()
        router.push('/pro')
      }}
    >
      See Settlr Pro
    </Button>
  )
}

const styles = StyleSheet.create({
  body: { alignItems: 'center', paddingHorizontal: 24, paddingTop: 14 },
  actions: { alignSelf: 'stretch', marginHorizontal: -8, paddingTop: 20, gap: 10 },
})
