import { useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'

import { Button } from '@/components/button'
import { Segmented, Switch } from '@/components/controls'
import { Icons } from '@/components/icons'
import { toast } from '@/components/overlay'
import { pitchPro, ProBadge, usePlan } from '@/components/pro'
import { ripple } from '@/components/ripple'
import { Screen, TopBar } from '@/components/screen'
import { Bar, Card, Rise, Row } from '@/components/surfaces'
import { Text, Title } from '@/components/text'
import { GroupTile, Tile } from '@/components/tiles'
import { loadFont } from '@/lib/fonts'
import { setPrefs, usePrefs, type Prefs } from '@/lib/prefs'
import { ACCENT_NAMES, ACCENTS, FONT_NAMES, FONTS, fontStyle, paletteOf, TONE_NAMES, TONES, useColors, useIsDark, type Font } from '@/theme'

/** How the app looks on this phone: the theme, and with Pro the accent, tone and font. */
export default function AppearanceScreen() {
  const colors = useColors()
  const isDark = useIsDark()
  const prefs = usePrefs()
  const { pro } = usePlan()
  const [loading, setLoading] = useState<Font | null>(null)

  function pick(patch: Partial<Prefs>) {
    if (pro === false) {
      pitchPro({ icon: Icons.palette, title: 'Make it yours with Pro', body: 'Every accent, base tone and font, on this phone and on the website.' })
      return
    }
    setPrefs(patch)
  }

  async function pickFont(font: Font) {
    if (pro === false) return pick({ font })
    setLoading(font)
    try {
      await loadFont(font)
      setPrefs({ font })
    } catch {
      toast('That font didn’t load. Try again.', { tone: 'bad' })
    } finally {
      setLoading(null)
    }
  }

  return (
    <Screen>
      <TopBar />
      <View style={{ paddingHorizontal: 20 }}>
        <Title>Appearance</Title>
      </View>
      <Rise index={1}>
        {/* What it looks like, as you pick. */}
        <View pointerEvents="none" importantForAccessibility="no-hide-descendants" aria-hidden>
          <Card style={styles.preview}>
            <View style={styles.line}>
              <GroupTile id="preview" name="Goa Trip" size={44} radius={15} />
              <View style={{ flex: 1 }}>
                <Text weight={700} size={15.5}>
                  Goa Trip
                </Text>
                <Text size={13} color="muted">
                  5 people
                </Text>
              </View>
              <Button size="sm">Settle up</Button>
            </View>
            <View style={{ marginTop: 14 }}>
              <Bar value={0.62} color={colors.accent} />
            </View>
          </Card>
        </View>
      </Rise>

      <Heading>Theme</Heading>
      <Segmented
        style={{ marginHorizontal: 16 }}
        value={prefs.theme}
        onChange={(theme) => setPrefs({ theme })}
        options={[
          { value: 'system', label: 'System' },
          { value: 'light', label: 'Light', icon: Icons.sun },
          { value: 'dark', label: 'Dark', icon: Icons.moon },
        ]}
        label="Theme"
      />

      <Heading pro>Accent colour</Heading>
      <View accessibilityRole="radiogroup" accessibilityLabel="Accent colour" style={styles.dots}>
        {ACCENTS.map((accent) => {
          const on = prefs.accent === accent
          const look = paletteOf(isDark, accent, prefs.tone)
          return (
            <Pressable
              key={accent}
              accessibilityRole="radio"
              accessibilityLabel={ACCENT_NAMES[accent]}
              aria-checked={on}
              accessibilityState={{ checked: on }}
              onPress={() => pick({ accent })}
              hitSlop={4}
              style={[styles.ring, { borderColor: on ? look.accent : 'transparent' }]}
            >
              <View style={[styles.dot, { backgroundColor: look.accent }]}>{on ? <Icons.check color={look.onAccent} size={18} /> : null}</View>
            </Pressable>
          )
        })}
      </View>

      <Heading pro>Base tone</Heading>
      <View accessibilityRole="radiogroup" accessibilityLabel="Base tone" style={styles.grid}>
        {TONES.map((tone) => {
          const day = paletteOf(false, 'violet', tone)
          const night = paletteOf(true, 'violet', tone)
          return (
            <Option key={tone} label={TONE_NAMES[tone]} on={prefs.tone === tone} onPress={() => pick({ tone })}>
              <View style={styles.swatch}>
                <View style={{ flex: 1, backgroundColor: day.surface3 }} />
                <View style={{ flex: 1, backgroundColor: night.surface }} />
              </View>
            </Option>
          )
        })}
      </View>

      <Heading pro>Font</Heading>
      <View accessibilityRole="radiogroup" accessibilityLabel="Font" style={styles.grid}>
        {FONTS.map((font) => (
          <Option key={font} label={FONT_NAMES[font]} on={prefs.font === font} busy={loading === font} onPress={() => pickFont(font)}>
            {/* In its own face once it's loaded; until then, in the current one. */}
            <Text size={24} lineHeight={30} align="center" style={font === prefs.font || font === 'manrope' || font === 'system' ? fontStyle('Manrope_800ExtraBold', font) : undefined}>
              Aa
            </Text>
          </Option>
        ))}
      </View>

      <Card style={{ marginTop: 24, marginHorizontal: 16 }}>
        <Row
          minHeight={64}
          leading={<Tile hue="blue" size={40} radius={13} icon={Icons.spark} iconSize={18} />}
          title="Reduce motion"
          titleSize={15}
          subtitle="Always on when Android’s Remove animations is"
          wrap
          end={<Switch label="Reduce motion" value={prefs.reduceMotion} onChange={(reduceMotion) => setPrefs({ reduceMotion })} />}
        />
      </Card>
    </Screen>
  )
}

function Heading({ children, pro = false }: { children: string; pro?: boolean }) {
  return (
    <View style={styles.heading}>
      <Text accessibilityRole="header" weight={700} size={13} color="muted">
        {children}
      </Text>
      {pro ? <ProBadge /> : null}
    </View>
  )
}

function Option({ label, on, busy = false, onPress, children }: { label: string; on: boolean; busy?: boolean; onPress: () => void; children: React.ReactNode }) {
  const colors = useColors()
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      aria-checked={on}
      accessibilityState={{ checked: on, busy }}
      onPress={onPress}
      android_ripple={ripple(colors.text)}
      style={[styles.option, { backgroundColor: colors.surface2, borderColor: on ? colors.accent : colors.surface2, opacity: busy ? 0.6 : 1 }]}
    >
      {children}
      <Text weight={700} size={12.5} align="center" numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  preview: { marginTop: 14, marginHorizontal: 16, padding: 16 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 24, paddingHorizontal: 20, marginTop: 24, marginBottom: 10 },
  dots: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 20 },
  ring: { width: 50, height: 50, borderRadius: 25, borderWidth: 2.5, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  grid: { flexDirection: 'row', gap: 8, paddingHorizontal: 16 },
  option: { flex: 1, minWidth: 0, padding: 10, borderRadius: 18, borderWidth: 2, gap: 6, overflow: 'hidden' },
  swatch: { height: 44, borderRadius: 11, overflow: 'hidden', flexDirection: 'row' },
})
