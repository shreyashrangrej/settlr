import { api } from '@settlr/backend/convex/_generated/api'
import type { Id } from '@settlr/backend/convex/_generated/dataModel'
import { useMutation, useQuery } from 'convex/react'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { Button, IconButton } from '@/components/button'
import { Icons } from '@/components/icons'
import { openExpense, PaymentTile } from '@/components/ledger'
import { confirm, Sheet, SheetTitle, toast } from '@/components/overlay'
import { Screen, TopBar } from '@/components/screen'
import { Card, Empty, Rise, Row, RowEnd, Rows, Section, Skeleton, SkeletonRows } from '@/components/surfaces'
import { Label, Sub, Text } from '@/components/text'
import { CategoryTile, Tile } from '@/components/tiles'
import { useRun } from '@/lib/actions'
import { balanceText, bankLabel, type Bank } from '@/lib/banks'
import { localIsoDate, shortDate, signedMoney } from '@/lib/format'
import { useColors } from '@/theme'

const PAGE = 30

/** One bank account: its balance, and what was paid from it. */
export default function BankScreen() {
  const colors = useColors()
  const router = useRouter()
  const params = useLocalSearchParams<{ bankId: string }>()
  const bankId = params.bankId ?? ''
  const today = localIsoDate()
  const [limit, setLimit] = useState(PAGE)
  const [menu, setMenu] = useState(false)
  const data = useQuery(api.banks.activity, { bankId, limit })
  // Kept while more loads, so the page doesn't blank out.
  const [shown, setShown] = useState(data)
  if (data !== undefined && data !== shown) setShown(data)
  const loaded = data === undefined ? shown : data

  if (loaded === null) {
    return (
      <Screen>
        <TopBar />
        <Empty icon={Icons.bank} title="This bank account isn’t here" hint="It may have been removed." />
      </Screen>
    )
  }

  const bank = loaded?.bank
  const add = () => router.push({ pathname: '/add', params: { kind: 'personal', bank: bankId } })

  return (
    <View style={styles.flex}>
      <Screen>
        <TopBar
          backLabel="Back to bank accounts"
          actions={bank ? <IconButton icon={Icons.more} label="Bank options" onPress={() => setMenu(true)} /> : null}
        />
        {bank === undefined ? (
          <View style={styles.center}>
            <Skeleton width={64} height={64} radius={20} />
            <Skeleton width={180} height={24} style={{ marginTop: 12 }} />
          </View>
        ) : (
          <Rise index={1} style={styles.center}>
            <Tile hue="blue" size={64} radius={20} icon={Icons.bank} iconSize={28} />
            <Text accessibilityRole="header" display weight={700} size={28} lineHeight={34} tracking={-0.03} align="center" style={{ marginTop: 12 }}>
              {bankLabel(bank)}
            </Text>
          </Rise>
        )}

        <Rise index={2}>
          <Card style={styles.total}>
            <Label style={{ textAlign: 'center' }}>Balance</Label>
            <Text
              display
              weight={800}
              size={42}
              lineHeight={48}
              tracking={-0.04}
              tabular
              align="center"
              color={bank && bank.balanceCents < 0 ? colors.owe : undefined}
              adjustsFontSizeToFit
              numberOfLines={1}
            >
              {bank ? balanceText(bank.balanceCents, bank.currency) : ' '}
            </Text>
            {bank && bank.balanceCents < 0 ? <Sub align="center">Overdrawn</Sub> : null}
            <View style={styles.actions}>
              <Button
                size="md"
                variant="tonal"
                icon={Icons.pen}
                style={styles.flex}
                disabled={!bank}
                onPress={() => router.push({ pathname: '/banks/new', params: { id: bankId } })}
              >
                Edit balance
              </Button>
              <Button size="md" icon={Icons.plus} style={styles.flex} disabled={!bank} onPress={add}>
                Add expense
              </Button>
            </View>
          </Card>
        </Rise>

        <Section title="Paid from it" />
        <Rise index={3} style={styles.gutter}>
          {loaded === undefined || bank === undefined ? (
            <SkeletonRows count={3} />
          ) : loaded.items.length === 0 ? (
            <Card>
              <Empty
                icon={Icons.phone}
                title="Nothing paid from it yet"
                hint="Pick this bank under “Paid with” when you add an expense, or when you settle up by UPI."
                action="Add expense"
                onAction={add}
              />
            </Card>
          ) : (
            <Card>
              <Rows>
                {loaded.items.map((item) => (
                  <Row
                    key={item.key}
                    leading={
                      item.category ? <CategoryTile category={item.category} customCategory={item.customCategory} /> : <PaymentTile incoming={false} />
                    }
                    title={item.description}
                    subtitle={`${item.where?.name ?? 'Personal'} · ${shortDate(item.date, today)}`}
                    end={<RowEnd amount={signedMoney(-item.cents, bank.currency)} />}
                    onPress={() =>
                      item.kind === 'expense'
                        ? openExpense(router, { source: item.source, id: item.id, parentId: item.where?.id, date: item.date })
                        : router.push(item.source === 'friend' ? `/friends/${item.where!.id}` : `/groups/${item.where!.id}`)
                    }
                  />
                ))}
              </Rows>
            </Card>
          )}
          {loaded?.hasMore ? (
            <Button variant="neutral" size="md" style={{ marginTop: 12 }} loading={data === undefined} onPress={() => setLimit((l) => l + PAGE)}>
              Show more
            </Button>
          ) : null}
          <Sub style={{ marginTop: 12 }}>The whole amount comes off, even when it’s split: that’s what left your bank.</Sub>
        </Rise>
      </Screen>
      {bank ? <BankMenu open={menu} onClose={() => setMenu(false)} bank={bank} /> : null}
    </View>
  )
}

function BankMenu({ open, onClose, bank }: { open: boolean; onClose: () => void; bank: Bank & { id: Id<'bankAccounts'> } }) {
  const colors = useColors()
  const router = useRouter()
  const remove = useMutation(api.banks.remove)
  const { run } = useRun()
  const label = bankLabel(bank)

  async function del() {
    onClose()
    const ok = await confirm({
      title: `Remove ${label}?`,
      body: 'What you paid from it stays, still marked as paid by UPI.',
      confirm: 'Remove',
      destructive: true,
    })
    if (!ok) return
    const done = await run(() => remove({ bankId: bank.id }))
    if (done !== undefined) {
      toast(`Removed ${label}`)
      router.back()
    }
  }

  return (
    <Sheet open={open} onClose={onClose} label="Bank options">
      <SheetTitle kicker={balanceText(bank.balanceCents, bank.currency)}>{label}</SheetTitle>
      <View style={{ paddingVertical: 8 }}>
        <Row
          minHeight={56}
          leading={<Tile size={40} radius={13} icon={Icons.pen} iconSize={18} />}
          title="Edit"
          accessibilityLabel="Edit"
          subtitle="Name, last digits, balance"
          titleSize={15}
          onPress={() => {
            onClose()
            router.push({ pathname: '/banks/new', params: { id: bank.id } })
          }}
        />
        <Row
          minHeight={56}
          leading={<Tile size={40} radius={13} bg={colors.oweSoft} fg={colors.owe} icon={Icons.trash} iconSize={18} />}
          title="Remove bank account"
          accessibilityLabel="Remove bank account"
          titleColor={colors.owe}
          titleSize={15}
          onPress={del}
        />
      </View>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  gutter: { marginHorizontal: 16 },
  center: { alignItems: 'center', paddingHorizontal: 20 },
  total: { marginTop: 18, marginHorizontal: 16, padding: 18 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 14 },
})
