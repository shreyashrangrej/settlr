import { api } from '@settlr/backend/convex/_generated/api'
import { shiftMonth } from '@settlr/shared/format'
import { useQuery } from 'convex/react'
import { useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { CategoryBars } from '@/components/category-bars'
import { Icons } from '@/components/icons'
import { MonthItemRow } from '@/components/ledger'
import { MonthNav } from '@/components/month-nav'
import { Screen, TopBar } from '@/components/screen'
import { Card, Empty, Rise, Rows, Section, SkeletonRows } from '@/components/surfaces'
import { Label, Sub, Text, Title } from '@/components/text'
import { categoryLook } from '@/lib/category'
import { localIsoDate, money, monthName } from '@/lib/format'
import { usePrefs } from '@/lib/prefs'
import { monthChange } from '@/lib/recap'
import { useColors } from '@/theme'

const args = (month: string) => ({ month, q: '', category: 'all' as const, source: 'all' as const, sort: 'amount' as const, order: 'desc' as const, limit: 5 })

/** A month in review: what you spent, against the month before, and on what. */
export default function RecapScreen() {
  const colors = useColors()
  const prefs = usePrefs()
  const params = useLocalSearchParams<{ month?: string }>()
  const today = localIsoDate()
  const thisMonth = today.slice(0, 7)
  const [month, setMonth] = useState(params.month && /^\d{4}-\d{2}$/.test(params.month) && params.month < thisMonth ? params.month : thisMonth)
  const last = shiftMonth(month, -1)
  const now = useQuery(api.expenses.month, args(month))
  const before = useQuery(api.expenses.month, args(last))

  const main = now?.totals[0]
  const currency = main?.currency ?? prefs.currency
  const share = main?.share ?? 0
  const was = before?.totals.find((t) => t.currency === currency)?.share ?? 0
  const change = monthChange(share, was)
  const slices = now?.byCategory.filter((c) => c.currency === currency) ?? []
  const top = slices[0]

  return (
    <Screen>
      <TopBar backLabel="Back to spending" />
      <View style={styles.head}>
        <Label>Monthly recap</Label>
        <Title>{`${monthName(month, today)} in review`}</Title>
        <View style={{ marginTop: 12 }}>
          <MonthNav month={month} today={today} onChange={setMonth} />
        </View>
      </View>
      {now === undefined || before === undefined ? (
        <View style={styles.gap}>
          <SkeletonRows count={4} />
        </View>
      ) : !main ? (
        <Empty icon={Icons.chart} title="Nothing spent" hint={`Nothing was added in ${monthName(month, today)}.`} />
      ) : (
        <>
          <Rise index={1}>
            <View style={[styles.hero, { backgroundColor: colors.hero }]}>
              <Text weight={600} size={14} color="heroDim">
                You spent (your share)
              </Text>
              <Text display weight={800} size={50} lineHeight={58} tracking={-0.045} tabular color="onHero" adjustsFontSizeToFit numberOfLines={1}>
                {money(share, currency)}
              </Text>
              <View style={[styles.change, { backgroundColor: colors.heroTile }]}>
                <Text weight={700} size={13.5} color="onHero">
                  {change === null
                    ? `Nothing in ${monthName(last, today)} to compare with`
                    : change === 0
                      ? `The same as ${monthName(last, today)}`
                      : `${Math.abs(change)}% ${change < 0 ? 'less' : 'more'} than ${monthName(last, today)}’s ${money(was, currency)}`}
                </Text>
              </View>
              {now.totals.length > 1 ? (
                <Text weight={600} size={13} color="heroDim" style={{ marginTop: 8 }}>
                  {`and ${now.totals.slice(1).map((t) => money(t.share, t.currency)).join(', ')}`}
                </Text>
              ) : null}
            </View>
          </Rise>
          <Rise index={2} style={styles.pair}>
            <Card style={styles.stat}>
              <Label>Expenses</Label>
              <Text display weight={800} size={26} lineHeight={32} tabular>
                {String(main.count)}
              </Text>
              <Sub>{`About ${money(Math.round(share / main.count), currency)} each`}</Sub>
            </Card>
            <Card style={styles.stat}>
              <Label>Top category</Label>
              <Text display weight={800} size={26} lineHeight={32} numberOfLines={1} adjustsFontSizeToFit>
                {top ? categoryLook(top).name : 'None'}
              </Text>
              <Sub>{top ? `${money(top.cents, currency)} · ${Math.round((top.cents / share) * 100)}%` : 'Your share was nothing'}</Sub>
            </Card>
          </Rise>
          {slices.length > 0 ? (
            <Rise index={3}>
              <Card style={styles.where}>
                <Text weight={800} size={15} style={{ marginBottom: 12 }}>
                  Where it went
                </Text>
                <CategoryBars slices={slices} currency={currency} />
                <View style={[styles.sources, { borderTopColor: colors.divider }]}>
                  <Sub>{`Groups ${money(main.group, currency)} · Friends ${money(main.friend, currency)} · Personal ${money(main.personal, currency)}`}</Sub>
                </View>
              </Card>
            </Rise>
          ) : null}
          <Section title="Biggest expenses" right={<Label>whole amount</Label>} />
          <Rise index={4}>
            <Card style={{ marginHorizontal: 16 }}>
              <Rows>
                {now.items.map((item) => (
                  <MonthItemRow key={item.key} item={item} today={today} mode="whole" />
                ))}
              </Rows>
            </Card>
          </Rise>
        </>
      )}
    </Screen>
  )
}

const styles = StyleSheet.create({
  head: { paddingHorizontal: 20 },
  gap: { marginTop: 16, marginHorizontal: 16 },
  hero: { marginTop: 16, marginHorizontal: 16, padding: 20, borderRadius: 28 },
  change: { alignSelf: 'flex-start', marginTop: 8, paddingVertical: 6, paddingHorizontal: 12, borderRadius: 15 },
  pair: { flexDirection: 'row', gap: 10, marginTop: 12, marginHorizontal: 16 },
  stat: { flex: 1, minWidth: 0, paddingVertical: 14, paddingHorizontal: 16 },
  where: { marginTop: 12, marginHorizontal: 16, paddingVertical: 16, paddingHorizontal: 18 },
  sources: { marginTop: 14, paddingTop: 12, borderTopWidth: 1 },
})
