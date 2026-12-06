import { api } from '@settlr/backend/convex/_generated/api'
import { plural } from '@settlr/shared/format'
import { isCategory } from '@settlr/shared/schemas'
import { whatsappLink } from '@settlr/shared/share'
import { useQuery } from 'convex/react'
import * as Linking from 'expo-linking'
import { useLocalSearchParams } from 'expo-router'
import { StyleSheet, View } from 'react-native'

import { Button } from '@/components/button'
import { Icons, type IconComponent } from '@/components/icons'
import { Screen, TopBar } from '@/components/screen'
import { Card, Empty, Rise, Row, Rows, Section, SkeletonRows } from '@/components/surfaces'
import { Label, Sub, Text } from '@/components/text'
import { Avatar, CategoryTile, Tile } from '@/components/tiles'
import { categoryLook } from '@/lib/category'
import { localIsoDate, money, shortDate } from '@/lib/format'
import { useColors } from '@/theme'

/**
 * Trip Wrapped: a look back at a trip (or any group): the total, per
 * person and per day, the priciest day, the biggest splurge, who covered
 * the most, the top category, the thing bought most often, then who paid
 * what against their share. Shared to WhatsApp as a short summary.
 */
export default function WrappedScreen() {
  const colors = useColors()
  const today = localIsoDate()
  const { groupId = '' } = useLocalSearchParams<{ groupId: string }>()
  const data = useQuery(api.trips.wrapped, { groupId })

  if (data === null) {
    return (
      <Screen>
        <TopBar />
        <Empty icon={Icons.users} title="This group isn’t here" />
      </Screen>
    )
  }

  if (data === undefined) {
    return (
      <Screen>
        <TopBar />
        <View style={[styles.gutter, { marginTop: 18 }]}>
          <SkeletonRows count={4} />
        </View>
      </Screen>
    )
  }

  const m = (cents: number) => money(cents, data.currency)
  const back = `Back to ${data.name}`
  if (data.expenseCount === 0) {
    return (
      <Screen>
        <TopBar backLabel={back} />
        <Empty icon={Icons.spark} title="Nothing to wrap yet" hint="Add a few expenses and the highlights show up here." />
      </Screen>
    )
  }

  const top = data.topCategory && isCategory(data.topCategory.category) ? data.topCategory : null
  const summary = [
    `${data.name} Wrapped 🎉`,
    `${m(data.totalCents)} across ${plural(data.expenseCount, 'expense')}`,
    `${m(data.perPersonCents)} a person${data.dayCount > 1 ? `, ${m(data.perDayCents)} a day` : ''}`,
    data.biggest && `Biggest splurge: ${data.biggest.description} (${m(data.biggest.amountCents)})`,
    data.topPayer && `Covered the most: ${data.topPayer.name}`,
    data.favourite && `Bought most often: ${data.favourite.description} ×${data.favourite.count}`,
  ]
    .filter(Boolean)
    .join('\n')

  const facts: Array<{ label: string; value: string; hint: string; icon?: IconComponent; tile?: React.ReactNode }> = []
  if (data.priciestDay) facts.push({ label: 'Priciest day', value: shortDate(data.priciestDay.date, today), hint: m(data.priciestDay.cents), icon: Icons.zap })
  if (data.biggest) facts.push({ label: 'Biggest splurge', value: data.biggest.description, hint: `${m(data.biggest.amountCents)} on ${shortDate(data.biggest.date, today)}`, icon: Icons.ticket })
  if (data.topPayer) facts.push({ label: 'Covered the most', value: data.topPayer.name, hint: `Paid ${m(data.topPayer.paidCents)}`, icon: Icons.wallet })
  if (top && isCategory(top.category)) {
    facts.push({
      label: 'Top category',
      value: categoryLook({ category: top.category, customCategory: null }).name,
      hint: `${m(top.cents)} · ${Math.round((top.cents / Math.max(1, data.totalCents)) * 100)}%`,
      tile: <CategoryTile category={top.category} customCategory={null} size={40} radius={13} iconSize={18} />,
    })
  }
  if (data.favourite) facts.push({ label: 'Bought most often', value: data.favourite.description, hint: `${data.favourite.count} times`, icon: Icons.repeat })

  return (
    <Screen>
      <TopBar backLabel={back} />
      <Rise index={1}>
        <Card style={[styles.gutter, styles.hero, { backgroundColor: colors.accentSoft }]}>
          <Label>
            {data.isTrip ? 'Trip Wrapped' : 'Wrapped'}
            {data.startDate && data.endDate ? ` · ${shortDate(data.startDate, today)} – ${shortDate(data.endDate, today)}` : ''}
          </Label>
          <Text accessibilityRole="header" weight={700} size={15} numberOfLines={1}>
            {data.name}
          </Text>
          <Text display weight={800} size={44} lineHeight={50} tracking={-0.04} tabular>
            {m(data.totalCents)}
          </Text>
          <Sub weight={700}>
            {plural(data.expenseCount, 'expense')} · {m(data.perPersonCents)} a person
            {data.dayCount > 1 ? ` · ${m(data.perDayCents)} a day over ${plural(data.dayCount, 'day')}` : ''}
          </Sub>
          <Button size="md" variant="contrast" icon={Icons.send} style={{ marginTop: 12, alignSelf: 'flex-start' }} onPress={() => Linking.openURL(whatsappLink(summary))}>
            Share on WhatsApp
          </Button>
        </Card>
      </Rise>

      <View style={[styles.gutter, styles.facts]}>
        {facts.map((fact, i) => (
          <Rise key={fact.label} index={i + 2} style={styles.fact}>
            <Card style={styles.factCard}>
              {fact.tile ?? <Tile size={40} radius={13} icon={fact.icon} iconSize={18} />}
              <Label style={{ marginTop: 10 }}>{fact.label}</Label>
              <Text weight={800} size={16} numberOfLines={1}>
                {fact.value}
              </Text>
              <Sub numberOfLines={1}>{fact.hint}</Sub>
            </Card>
          </Rise>
        ))}
      </View>

      <Section title="Who paid what" style={{ marginTop: 24 }} />
      <Card style={[styles.gutter, { paddingVertical: 4 }]}>
        <Rows inset={62}>
          {data.members.map((member) => (
            <Row
              key={member.id}
              minHeight={58}
              leading={<Avatar id={member.id} name={member.name} size="sm" />}
              title={member.name}
              titleSize={15}
              end={
                <View style={{ alignItems: 'flex-end' }}>
                  <Text weight={800} size={14.5} tabular>{`Paid ${m(member.paidCents)}`}</Text>
                  <Sub size={12.5} tabular>{`Share ${m(member.shareCents)}`}</Sub>
                </View>
              }
            />
          ))}
        </Rows>
      </Card>
    </Screen>
  )
}

const styles = StyleSheet.create({
  gutter: { marginHorizontal: 16 },
  hero: { marginTop: 8, padding: 18, gap: 4 },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 12 },
  fact: { width: '48%', flexGrow: 1 },
  factCard: { padding: 14 },
})
