import { api } from '@settlr/backend/convex/_generated/api'
import type { Id } from '@settlr/backend/convex/_generated/dataModel'
import { isPending } from '@settlr/backend/optimistic'
import { FIRST_BILL, LAST_BILL } from '@settlr/shared/cards'
import { useMutation, useQuery } from 'convex/react'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { Button, IconButton } from '@/components/button'
import { Icons } from '@/components/icons'
import { openExpense } from '@/components/ledger'
import { confirm, Sheet, SheetTitle, toast } from '@/components/overlay'
import { Screen, TopBar } from '@/components/screen'
import { Bar, Card, Empty, Rise, Row, RowEnd, Rows, Section, Skeleton, SkeletonRows } from '@/components/surfaces'
import { Label, Sub, Text } from '@/components/text'
import { Badge, CategoryTile, Tile } from '@/components/tiles'
import { useRun } from '@/lib/actions'
import { billDates, billSpan, billTitle, cardDays, cardLabel, limitText, limitUsed } from '@/lib/cards'
import { totalsText } from '@/lib/family'
import { localIsoDate, money, shortDate } from '@/lib/format'
import { useColors } from '@/theme'

/** One credit card: a bill (the next one, or an earlier one) and what's on it. */
export default function CardScreen() {
  const colors = useColors()
  const router = useRouter()
  const params = useLocalSearchParams<{ cardId: string }>()
  const cardId = params.cardId ?? ''
  const today = localIsoDate()
  const [offset, setOffset] = useState(0)
  const [menu, setMenu] = useState(false)
  const data = useQuery(api.creditCards.statement, { cardId, today, offset })
  // Kept while the next bill loads, so the page doesn't blank out.
  const [shown, setShown] = useState(data)
  if (data !== undefined && data !== shown) setShown(data)
  const bill = data === undefined ? shown : data

  if (bill === null) {
    return (
      <Screen>
        <TopBar />
        <Empty icon={Icons.card} title="This card isn’t here" hint="It may have been removed." />
      </Screen>
    )
  }

  const card = bill?.card
  const label = card ? cardLabel(card) : ''
  // The bill on screen, which is still the last one while the next loads.
  const at = bill?.offset ?? offset
  const used = bill && card && at === 0 ? limitUsed(bill.totals, card) : null
  const add = () => router.push({ pathname: '/add', params: { kind: 'personal', card: cardId } })

  return (
    <View style={styles.flex}>
      <Screen>
        <TopBar
          backLabel="Back to cards"
          actions={card ? <IconButton icon={Icons.more} label="Card options" onPress={() => setMenu(true)} /> : null}
        />
        {card === undefined ? (
          <View style={styles.center}>
            <Skeleton width={64} height={64} radius={20} />
            <Skeleton width={180} height={24} style={{ marginTop: 12 }} />
          </View>
        ) : (
          <Rise index={1} style={styles.center}>
            <Tile hue="violet" size={64} radius={20} icon={Icons.card} iconSize={28} />
            <Text accessibilityRole="header" display weight={700} size={28} lineHeight={34} tracking={-0.03} align="center" style={{ marginTop: 12 }}>
              {label}
            </Text>
            <View style={{ marginTop: 8 }}>
              <Badge size="md" icon={Icons.cal}>
                {cardDays(card)}
              </Badge>
            </View>
          </Rise>
        )}

        <Rise index={2}>
          <Card style={styles.total}>
            <View style={styles.billRow}>
              <IconButton icon={Icons.chevL} label="Previous bill" size={34} iconSize={17} onPress={() => setOffset((o) => o - 1)} disabled={offset <= FIRST_BILL} />
              <Label>{billTitle(at)}</Label>
              <IconButton icon={Icons.chevR} label="Next bill" size={34} iconSize={17} onPress={() => setOffset((o) => o + 1)} disabled={offset >= LAST_BILL} />
            </View>
            <Text
              display
              weight={800}
              size={42}
              lineHeight={48}
              tracking={-0.04}
              tabular
              align="center"
              adjustsFontSizeToFit
              numberOfLines={1}
            >
              {bill && card ? totalsText(bill.totals) || money(0, card.currency) : ' '}
            </Text>
            <Sub align="center">{bill ? billDates(bill, today) : ' '}</Sub>
            {used !== null && bill && card ? (
              <View style={{ marginTop: 12, gap: 6 }}>
                <Bar value={Math.min(used, 1)} color={used > 1 ? colors.owe : colors.accent} height={6} />
                <Sub align="center">{limitText(bill.totals, card)}</Sub>
              </View>
            ) : null}
            {at === 0 ? (
              <Button size="md" icon={Icons.plus} wide style={{ marginTop: 14 }} onPress={add}>
                Add expense
              </Button>
            ) : null}
          </Card>
        </Rise>

        <Section
          title={bill ? billSpan(bill, today) : ' '}
          right={bill ? <Label>{bill.items.length === 1 ? '1 expense' : `${bill.items.length} expenses`}</Label> : undefined}
        />
        <Rise index={3} style={styles.gutter}>
          {bill === undefined ? (
            <SkeletonRows count={3} />
          ) : bill.items.length === 0 ? (
            <Card>
              <Empty
                icon={Icons.card}
                title="Nothing on this bill"
                hint={
                  at === 0
                    ? 'Pick this card under “Paid with” when you add an expense you paid for.'
                    : at > 0
                      ? 'Expenses with a future date land on the bill they’ll be charged to.'
                      : 'Nothing was paid with this card then.'
                }
                action={at === 0 ? 'Add expense' : undefined}
                onAction={add}
              />
            </Card>
          ) : (
            <Card>
              <Rows>
                {bill.items.map((e) => (
                  <Row
                    key={e.key}
                    leading={<CategoryTile category={e.category} customCategory={e.customCategory} />}
                    title={e.description}
                    subtitle={`${e.where?.name ?? (e.forMember ? `For ${e.forMember.name}` : 'Personal')} · ${shortDate(e.date, today)}`}
                    end={<RowEnd amount={money(e.amountCents, e.currency)} />}
                    pending={isPending(e.id)}
                    onPress={() => openExpense(router, { source: e.source, id: e.id, parentId: e.where?.id, date: e.date })}
                  />
                ))}
              </Rows>
            </Card>
          )}
          {bill?.truncated ? <Sub style={{ marginTop: 10 }}>This bill has a lot of expenses; only the latest are shown and added up.</Sub> : null}
          <Sub style={{ marginTop: 12 }}>The whole amount counts, even when it’s split: that’s what the card was charged.</Sub>
        </Rise>
      </Screen>
      {card ? <CardMenu open={menu} onClose={() => setMenu(false)} card={card} /> : null}
    </View>
  )
}

function CardMenu({
  open,
  onClose,
  card,
}: {
  open: boolean
  onClose: () => void
  card: { id: Id<'creditCards'>; name: string; last4: string | null; statementDay: number; dueDay: number }
}) {
  const colors = useColors()
  const router = useRouter()
  const remove = useMutation(api.creditCards.remove)
  const { run } = useRun()
  const label = cardLabel(card)

  async function del() {
    onClose()
    const ok = await confirm({
      title: `Remove ${label}?`,
      body: 'Its expenses stay, still marked as paid by card.',
      confirm: 'Remove',
      destructive: true,
    })
    if (!ok) return
    const done = await run(() => remove({ cardId: card.id }))
    if (done !== undefined) {
      toast(`Removed ${label}`)
      router.back()
    }
  }

  return (
    <Sheet open={open} onClose={onClose} label="Card options">
      <SheetTitle kicker={cardDays(card)}>{label}</SheetTitle>
      <View style={{ paddingVertical: 8 }}>
        <Row
          minHeight={56}
          leading={<Tile size={40} radius={13} icon={Icons.pen} iconSize={18} />}
          title="Edit"
          accessibilityLabel="Edit"
          subtitle="Name, bill and due days, limit"
          titleSize={15}
          onPress={() => {
            onClose()
            router.push({ pathname: '/cards/new', params: { id: card.id } })
          }}
        />
        <Row
          minHeight={56}
          leading={<Tile size={40} radius={13} bg={colors.oweSoft} fg={colors.owe} icon={Icons.trash} iconSize={18} />}
          title="Remove card"
          accessibilityLabel="Remove card"
          titleColor={colors.owe}
          titleSize={15}
          onPress={del}
        />
      </View>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gutter: { marginHorizontal: 16 },
  center: { alignItems: 'center', paddingHorizontal: 20 },
  total: { marginTop: 20, marginHorizontal: 16, padding: 18 },
  billRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
})
