import { api } from '@settlr/backend/convex/_generated/api'
import { useQuery } from 'convex/react'
import { useRouter } from 'expo-router'
import { StyleSheet, View } from 'react-native'

import { IconButton } from '@/components/button'
import { Icons } from '@/components/icons'
import { Screen, TopBar } from '@/components/screen'
import { Bar, Card, Empty, Rise, Section, SkeletonRows } from '@/components/surfaces'
import { Label, Sub, Text } from '@/components/text'
import { Tile } from '@/components/tiles'
import { billDates, cardDays, cardLabel, lastBillOpen, limitText, limitUsed, sumTotals } from '@/lib/cards'
import { totalsText } from '@/lib/family'
import { localIsoDate, money, shortDate } from '@/lib/format'
import { useColors } from '@/theme'

/**
 * Credit cards: each card's next bill so far (what you paid with it since
 * its last bill was generated), and the last bill while it's still due.
 */
export default function CardsScreen() {
  const colors = useColors()
  const router = useRouter()
  const today = localIsoDate()
  const cards = useQuery(api.creditCards.overview, { today })
  const next = cards ? sumTotals(cards.map((c) => c.next.totals)) : []
  const add = () => router.push('/cards/new')

  return (
    <Screen>
      <TopBar
        title="Credit cards"
        backLabel="Back"
        actions={<IconButton icon={Icons.plus} tone="filled" label="Add card" onPress={add} />}
      />

      {cards && cards.length > 0 ? (
        <Rise index={1}>
          <Card style={styles.total}>
            <Label>Next bills so far</Label>
            <Text display weight={800} size={34} lineHeight={40} tracking={-0.035} tabular adjustsFontSizeToFit numberOfLines={1}>
              {totalsText(next) || money(0, cards[0]!.currency)}
            </Text>
            <Sub>{cards.length === 1 ? 'On 1 card' : `On ${cards.length} cards`}</Sub>
          </Card>
        </Rise>
      ) : null}

      <Section title="Your cards" right={cards && cards.length > 0 ? <Label>{cards.length}</Label> : undefined} />
      <Rise index={2} style={styles.list}>
        {cards === undefined ? (
          <SkeletonRows count={2} />
        ) : cards.length === 0 ? (
          <Card>
            <Empty
              icon={Icons.card}
              title="No credit cards yet"
              hint="Add a card with the day its bill is generated. Pay expenses with it and see what your next bill will be."
              action="Add card"
              onAction={add}
            />
          </Card>
        ) : (
          cards.map((card) => {
            const used = limitUsed(card.next.totals, card)
            const label = cardLabel(card)
            const next = totalsText(card.next.totals) || money(0, card.currency)
            const last = lastBillOpen(card.last, today)
              ? `Last bill ${totalsText(card.last.totals)} · due ${shortDate(card.last.due, today)}`
              : ''
            return (
              <Card key={card.id} onPress={() => router.push(`/cards/${card.id}`)} accessibilityLabel={`${label}, next bill so far ${next}${last ? `, ${last}` : ''}`} style={styles.card}>
                <View style={styles.head}>
                  <Tile hue="violet" size={40} radius={13} icon={Icons.card} iconSize={18} />
                  <View style={styles.grow}>
                    <Text weight={700} size={15} numberOfLines={1}>
                      {label}
                    </Text>
                    <Sub numberOfLines={1}>{cardDays(card)}</Sub>
                  </View>
                  <Icons.chevR color={colors.faint} size={18} />
                </View>
                <Label style={{ marginTop: 14 }}>Next bill so far</Label>
                <Text display weight={800} size={26} lineHeight={32} tabular numberOfLines={1} adjustsFontSizeToFit>
                  {next}
                </Text>
                <Sub>{`${card.next.count === 1 ? '1 expense' : `${card.next.count} expenses`} · ${billDates(card.next, today)}`}</Sub>
                {used !== null ? (
                  <View style={{ marginTop: 10, gap: 6 }}>
                    <Bar value={Math.min(used, 1)} color={used > 1 ? colors.owe : colors.accent} height={6} />
                    <Sub>{limitText(card.next.totals, card)}</Sub>
                  </View>
                ) : null}
                {last ? (
                  <Text weight={700} size={13} color="owe" style={{ marginTop: 8 }}>
                    {last}
                  </Text>
                ) : null}
                {card.truncated ? <Sub style={{ marginTop: 8 }}>There’s more on this card than is added up here.</Sub> : null}
              </Card>
            )
          })
        )}
      </Rise>
    </Screen>
  )
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  total: { marginTop: 14, marginHorizontal: 16, padding: 18, gap: 2 },
  list: { marginHorizontal: 16, gap: 12 },
  card: { padding: 16 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
})
