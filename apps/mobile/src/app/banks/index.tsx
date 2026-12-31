import { api } from '@settlr/backend/convex/_generated/api'
import { useQuery } from 'convex/react'
import { useRouter } from 'expo-router'
import { StyleSheet } from 'react-native'

import { IconButton } from '@/components/button'
import { Icons } from '@/components/icons'
import { Screen, TopBar } from '@/components/screen'
import { Card, Empty, Rise, Row, RowEnd, Rows, Section, SkeletonRows } from '@/components/surfaces'
import { Label, Sub, Text } from '@/components/text'
import { Tile } from '@/components/tiles'
import { allBalances, balanceText, bankLabel } from '@/lib/banks'
import { useColors } from '@/theme'

/** Bank accounts: what's in each, which goes down as you pay from it by UPI. */
export default function BanksScreen() {
  const colors = useColors()
  const router = useRouter()
  const banks = useQuery(api.banks.mine)
  const add = () => router.push('/banks/new')

  return (
    <Screen>
      <TopBar
        title="Bank accounts"
        backLabel="Back"
        actions={<IconButton icon={Icons.plus} tone="filled" label="Add bank" onPress={add} />}
      />

      {banks && banks.length > 0 ? (
        <Rise index={1}>
          <Card style={styles.total}>
            <Label>In your banks</Label>
            <Text display weight={800} size={34} lineHeight={40} tracking={-0.035} tabular adjustsFontSizeToFit numberOfLines={1}>
              {allBalances(banks)}
            </Text>
            <Sub>{banks.length === 1 ? 'In 1 account' : `In ${banks.length} accounts`}</Sub>
          </Card>
        </Rise>
      ) : null}

      <Section title="Your accounts" right={banks && banks.length > 0 ? <Label>{banks.length}</Label> : undefined} />
      <Rise index={2} style={styles.gutter}>
        {banks === undefined ? (
          <SkeletonRows count={2} />
        ) : banks.length === 0 ? (
          <Card>
            <Empty
              icon={Icons.bank}
              title="No bank accounts yet"
              hint="Add a bank with what’s in it now. Pick it when you pay by UPI, and its balance goes down by what you paid."
              action="Add bank"
              onAction={add}
            />
          </Card>
        ) : (
          <>
            <Card>
              <Rows>
                {banks.map((b) => {
                  const balance = balanceText(b.balanceCents, b.currency)
                  return (
                    <Row
                      key={b.id}
                      leading={<Tile hue="blue" size={42} radius={14} icon={Icons.bank} iconSize={19} />}
                      title={bankLabel(b)}
                      subtitle={b.balanceCents < 0 ? `${b.currency} · overdrawn` : b.currency}
                      end={<RowEnd amount={balance} color={b.balanceCents < 0 ? colors.owe : undefined} />}
                      accessibilityLabel={`${bankLabel(b)}, balance ${balance}`}
                      onPress={() => router.push(`/banks/${b.id}`)}
                    />
                  )
                })}
              </Rows>
            </Card>
            <Sub style={{ marginTop: 12 }}>
              Only you see your accounts. They aren’t connected to your bank: when money comes in, edit the balance.
            </Sub>
          </>
        )}
      </Rise>
    </Screen>
  )
}

const styles = StyleSheet.create({
  gutter: { marginHorizontal: 16 },
  total: { marginTop: 14, marginHorizontal: 16, padding: 18, gap: 2 },
})
