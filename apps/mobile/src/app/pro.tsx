import { api } from '@settlr/backend/convex/_generated/api'
import { FREE_FEATURES, PRO_FEATURES, PRO_PRICES, YEARLY_SAVING, type ProInterval } from '@settlr/shared/pro'
import { useAction, useQuery } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import * as WebBrowser from 'expo-web-browser'
import { useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'

import { Button } from '@/components/button'
import { Icons } from '@/components/icons'
import { ripple } from '@/components/ripple'
import { Screen, TopBar } from '@/components/screen'
import { Bar, Card, Rise, Section, Skeleton } from '@/components/surfaces'
import { Sub, Text, Title } from '@/components/text'
import { Badge, Tile } from '@/components/tiles'
import { useRun } from '@/lib/actions'
import { localIsoDate, longDate } from '@/lib/format'
import { cardShadow, useColors, useIsDark } from '@/theme'

type Status = FunctionReturnType<typeof api.billing.status>

/**
 * Settlr Pro: the two prices, what it adds, and the checkout (Dodo's page,
 * in the browser). Pro turns on from Dodo's webhook, so coming back this
 * page just follows the live status.
 */
export default function ProScreen() {
  const colors = useColors()
  const status = useQuery(api.billing.status)
  const checkout = useAction(api.billing.checkout)
  const portal = useAction(api.billing.portal)
  const { pending, run } = useRun()
  const [interval, setInterval] = useState<ProInterval>('year')

  async function open(link: () => Promise<string>) {
    const url = await run(link)
    if (url) await WebBrowser.openBrowserAsync(url)
  }

  return (
    <Screen
      footer={
        !status ? undefined : status.pro ? (
          status.canManage ? (
            <Button wide variant="neutral" icon={Icons.card} loading={pending} onPress={() => open(() => portal({}))}>
              Manage billing
            </Button>
          ) : undefined
        ) : (
          <>
            <Button wide icon={Icons.spark} loading={pending} disabled={!status.available} onPress={() => open(() => checkout({ interval }))}>
              {interval === 'year' ? 'Continue with yearly' : 'Continue with monthly'}
            </Button>
            <Sub size={12} align="center" style={{ paddingTop: 10 }}>
              {status.available ? 'Payment opens in your browser. Cancel any time.' : 'Payments aren’t set up on this server yet.'}
            </Sub>
          </>
        )
      }
    >
      <TopBar close />
      <Rise index={0} style={styles.head}>
        <Tile size={64} radius={22} bg={colors.accent} fg={colors.onAccent} icon={Icons.spark} iconSize={32} />
        <Title style={{ marginTop: 14 }}>Settlr Pro</Title>
        <Sub size={15} lineHeight={21} align="center" style={{ marginTop: 6 }}>
          {status?.pro ? 'Everything here is yours.' : 'Let Settlr do more of the bookkeeping.'}
        </Sub>
      </Rise>
      {!status ? (
        <View style={styles.plans}>
          <Skeleton height={112} radius={22} style={{ flex: 1 }} />
          <Skeleton height={112} radius={22} style={{ flex: 1 }} />
        </View>
      ) : status.pro ? (
        <CurrentPlan status={status} />
      ) : (
        <>
          <Lapsed status={status} />
          <View style={styles.plans} accessibilityRole="radiogroup" accessibilityLabel="Billing">
            <Plan name="Yearly" price={PRO_PRICES.year.label} note="About ₹67 a month" badge={`Save ${YEARLY_SAVING.percent}`} on={interval === 'year'} onPress={() => setInterval('year')} />
            <Plan name="Monthly" price={PRO_PRICES.month.label} note={PRO_PRICES.month.note} on={interval === 'month'} onPress={() => setInterval('month')} />
          </View>
        </>
      )}
      <Rise index={2}>
        <Card padded style={styles.features}>
          <Features items={PRO_FEATURES} />
        </Card>
      </Rise>
      {status && !status.pro ? (
        <>
          <Section title="Free, for ever" />
          <Card padded style={[styles.features, { marginTop: 0 }]}>
            <Features items={FREE_FEATURES} />
            <Usage status={status} />
          </Card>
        </>
      ) : null}
      <Sub align="center" style={{ paddingTop: 14, paddingHorizontal: 28 }}>
        Splitting and settling up stay free.
      </Sub>
    </Screen>
  )
}

const day = (ms: number) => longDate(localIsoDate(new Date(ms)))

function CurrentPlan({ status }: { status: Status }) {
  const colors = useColors()
  const sub = status.subscription
  let line = 'You have every Pro feature.'
  if (sub?.complimentary) line = 'Given to you by the Settlr team. Enjoy!'
  else if (sub && (sub.cancelAtPeriodEnd || sub.status === 'cancelled')) {
    line = `Cancelled: Pro stays on until ${day(sub.periodEnd)}, then you’re back on Free. Nothing you made is deleted.`
  } else if (sub?.periodEnd) line = `Billed ${sub.interval === 'year' ? 'yearly' : 'monthly'}. Renews on ${day(sub.periodEnd)}.`
  return (
    <View style={[styles.current, { backgroundColor: colors.accentSoft }]}>
      <Text weight={800} size={16} color="accentInk">
        You’re on Settlr Pro
      </Text>
      <Sub size={14} lineHeight={20} color="accentInk">
        {line}
      </Sub>
    </View>
  )
}

function Lapsed({ status }: { status: Status }) {
  const colors = useColors()
  const sub = status.subscription
  if (!sub || sub.access) return null
  return (
    <View style={[styles.current, { backgroundColor: colors.warnSoft }]}>
      <Text weight={800} size={15.5} color="warn">
        Pro is off
      </Text>
      <Sub size={14} lineHeight={20} color="warn">
        {sub.status === 'on_hold'
          ? 'Your last payment didn’t go through, so Pro is paused.'
          : sub.status === 'failed'
            ? 'That payment didn’t go through. You can try again below.'
            : 'Your subscription has ended. Everything you made with it is still here.'}
      </Sub>
    </View>
  )
}

function Plan({ name, price, note, badge, on, onPress }: { name: string; price: string; note: string; badge?: string; on: boolean; onPress: () => void }) {
  const colors = useColors()
  const isDark = useIsDark()
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      aria-checked={on}
      accessibilityLabel={`${name}, ${price}`}
      onPress={onPress}
      android_ripple={ripple(colors.accentInk)}
      style={[styles.plan, { backgroundColor: colors.surface, borderColor: on ? colors.accent : 'transparent' }, cardShadow(isDark)]}
    >
      <View style={styles.planTop}>
        <Text weight={700} size={14}>
          {name}
        </Text>
        {badge ? <Badge tone="owed">{badge}</Badge> : null}
      </View>
      <Text display weight={800} size={32} lineHeight={40} tabular>
        {price}
      </Text>
      <Sub>{note}</Sub>
    </Pressable>
  )
}

function Features({ items }: { items: ReadonlyArray<string> }) {
  const colors = useColors()
  return (
    <>
      {items.map((item) => (
        <View key={item} style={styles.feature}>
          <Icons.check color={colors.accentInk} size={18} />
          <Text weight={600} size={14.5} lineHeight={20} style={{ flex: 1 }}>
            {item}
          </Text>
        </View>
      ))}
    </>
  )
}

/** How much of this month's free AI is used. */
function Usage({ status }: { status: Status }) {
  const colors = useColors()
  const meters = [
    { label: 'Assistant messages', used: status.usage.assistant, max: status.limits.assistantPerMonth },
    { label: 'Receipt scans', used: status.usage.scans, max: status.limits.scansPerMonth },
  ]
  return (
    <View style={[styles.usage, { borderTopColor: colors.divider }]}>
      {meters.map((m) => {
        const count = m.used && m.used.resetsAt > Date.now() ? m.used.count : 0
        return (
          <View key={m.label} style={{ gap: 6 }}>
            <View style={styles.planTop}>
              <Sub weight={600}>{m.label}</Sub>
              <Sub weight={600} tabular>{`${count} of ${m.max} this month`}</Sub>
            </View>
            <Bar value={count / m.max} color={colors.accent} height={6} />
          </View>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  head: { alignItems: 'center', paddingHorizontal: 24 },
  plans: { flexDirection: 'row', gap: 10, marginHorizontal: 16, marginTop: 22 },
  plan: { flex: 1, borderRadius: 22, borderWidth: 2.5, padding: 14, overflow: 'hidden' },
  planTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 24, gap: 6 },
  features: { marginHorizontal: 16, marginTop: 14, gap: 12 },
  feature: { flexDirection: 'row', gap: 10 },
  current: { marginHorizontal: 16, marginTop: 20, borderRadius: 24, padding: 18, gap: 4 },
  usage: { borderTopWidth: 1, paddingTop: 14, gap: 12 },
})
