import { api } from '@settlr/backend/convex/_generated/api'
import { useQuery } from 'convex/react'
import { useLocalSearchParams } from 'expo-router'
import { StyleSheet, View } from 'react-native'

import { Donut } from '@/components/donut'
import { Icons } from '@/components/icons'
import { usePlan } from '@/components/pro'
import { ProPage } from '@/components/pro-page'
import { Screen, TopBar } from '@/components/screen'
import { Stats } from '@/components/stats'
import { Card, Empty, Rise, SkeletonRows } from '@/components/surfaces'
import { Label, Sub, Text, Title } from '@/components/text'
import { categoryLook } from '@/lib/category'
import { firstName, localIsoDate, money, monthName, signedMoney } from '@/lib/format'
import { useColors } from '@/theme'

/** Where a group's money goes. Settlr Pro. */
export default function GroupInsightsScreen() {
  const colors = useColors()
  const { groupId = '' } = useLocalSearchParams<{ groupId: string }>()
  const group = useQuery(api.groups.get, { groupId })
  const { pro } = usePlan()
  const today = localIsoDate()

  if (pro === false) {
    return (
      <ProPage
        icon={Icons.chart}
        title="Insights come with Pro"
        body="Where the group’s money goes, who pays most, and how spending moves month to month."
      />
    )
  }
  const me = group?.members.find((m) => m.id === group.meMemberId)
  const format = (cents: number) => (group ? money(cents, group.currency) : '')
  const categories = (group?.byCategory ?? []).filter((c) => c.cents > 0)
  const months = (group?.byMonth ?? []).slice(-6)
  const tallest = Math.max(1, ...months.map((m) => m.cents))
  const members = [...(group?.members ?? [])].sort((a, b) => b.paidCents - a.paidCents)
  const most = Math.max(1, ...members.flatMap((m) => [m.paidCents, m.owedCents]))

  return (
    <Screen>
      <TopBar backLabel={group ? `Back to ${group.name}` : 'Back'} />
      <View style={styles.pad}>
        <Label>{group?.name ?? ' '}</Label>
        <Title>Insights</Title>
      </View>
      {group === null ? (
        <Empty icon={Icons.users} title="This group isn’t here" />
      ) : group === undefined || pro === null ? (
        <View style={{ margin: 16 }}>
          <SkeletonRows count={4} />
        </View>
      ) : group.totalCents === 0 ? (
        <Empty icon={Icons.chart} title="No insights yet" hint="Add some expenses to see where the money goes." />
      ) : (
        <>
          <View style={{ height: 8 }} />
          <Stats
            items={[
              { label: 'Total spent', value: format(group.totalCents) },
              { label: 'Your share', value: format(me?.owedCents ?? 0) },
              { label: 'Average', value: format(Math.round(group.totalCents / Math.max(1, group.expenseCount))) },
            ]}
          />
          <Rise index={1}>
            <Card padded style={styles.card}>
              <Text accessibilityRole="header" weight={800} size={16}>
                By category
              </Text>
              <View style={styles.donut}>
                <Donut
                  label={`${categories.length} categories`}
                  parts={categories.map((c) => ({ value: c.cents, color: colors.hues[categoryLook(c).hue].fg }))}
                >
                  <Text weight={800} size={20} lineHeight={24}>
                    {group.expenseCount}
                  </Text>
                  <Label style={{ fontSize: 11 }}>{group.expenseCount === 1 ? 'expense' : 'expenses'}</Label>
                </Donut>
                <View style={[styles.grow, { gap: 9 }]}>
                  {categories.slice(0, 7).map((c) => (
                    <View key={c.category} style={styles.leg}>
                      <View style={[styles.swatch, { backgroundColor: colors.hues[categoryLook(c).hue].fg }]} />
                      <Text weight={700} size={13} numberOfLines={1} style={styles.grow}>
                        {categoryLook(c).name}
                      </Text>
                      <Sub tabular>{`${Math.round((c.cents / group.totalCents) * 100)}%`}</Sub>
                      <Text weight={700} size={13} tabular style={styles.legAmount}>
                        {format(c.cents)}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            </Card>
          </Rise>
          <Rise index={2}>
            <Card padded style={styles.card}>
              <Text accessibilityRole="header" weight={800} size={16}>
                By month
              </Text>
              <View style={styles.months}>
                {months.map((m, i) => (
                  <View key={m.month} style={styles.month} accessible accessibilityLabel={`${monthName(m.month, today)}: ${format(m.cents)}`}>
                    <Text weight={700} size={12} tabular numberOfLines={1} adjustsFontSizeToFit>
                      {format(m.cents)}
                    </Text>
                    <View style={{ width: '100%', height: Math.max(6, (m.cents / tallest) * 70), borderRadius: 10, backgroundColor: i === months.length - 1 ? colors.accent : colors.surface3 }} />
                    <Label>{monthName(m.month, today).slice(0, 3)}</Label>
                  </View>
                ))}
              </View>
            </Card>
          </Rise>
          <Rise index={3}>
            <Card padded style={styles.card}>
              <View style={styles.between}>
                <Text accessibilityRole="header" weight={800} size={16}>
                  Paid and share
                </Text>
                <View style={styles.keys}>
                  <View style={[styles.swatch, { backgroundColor: colors.accent }]} />
                  <Sub weight={700}>Paid</Sub>
                  <View style={[styles.swatch, { backgroundColor: colors.dim, marginLeft: 6 }]} />
                  <Sub weight={700}>Share</Sub>
                </View>
              </View>
              <View style={{ marginTop: 12, gap: 14 }}>
                {members.map((m) => {
                  const apart = m.paidCents - m.owedCents
                  const name = m.id === group.meMemberId ? 'You' : firstName(m.name)
                  return (
                    <View key={m.id} accessible accessibilityLabel={`${name} paid ${format(m.paidCents)}, share ${format(m.owedCents)}`}>
                      <View style={styles.between}>
                        <Text weight={700} size={13.5}>
                          {name}
                        </Text>
                        <Text weight={700} size={13.5} tabular color={apart > 0 ? colors.owed : apart < 0 ? colors.owe : colors.muted}>
                          {signedMoney(apart, group.currency)}
                        </Text>
                      </View>
                      <View style={[styles.line, { width: `${Math.max(1, (m.paidCents / most) * 100)}%`, backgroundColor: colors.accent }]} />
                      <View style={[styles.line, { width: `${Math.max(1, (m.owedCents / most) * 100)}%`, backgroundColor: colors.dim }]} />
                    </View>
                  )
                })}
              </View>
            </Card>
          </Rise>
        </>
      )}
    </Screen>
  )
}

const styles = StyleSheet.create({
  pad: { paddingHorizontal: 20 },
  grow: { flex: 1, minWidth: 0 },
  card: { marginTop: 12, marginHorizontal: 16 },
  donut: { flexDirection: 'row', alignItems: 'center', gap: 18, marginTop: 14 },
  leg: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  legAmount: { minWidth: 62, textAlign: 'right' },
  swatch: { width: 10, height: 10, borderRadius: 3 },
  months: { flexDirection: 'row', alignItems: 'flex-end', gap: 12, marginTop: 14 },
  month: { flex: 1, minWidth: 0, alignItems: 'center', gap: 5 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  keys: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  line: { height: 7, borderRadius: 4, marginTop: 4 },
})
