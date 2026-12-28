import { api } from '@settlr/backend/convex/_generated/api'
import { useMutation, useQuery } from 'convex/react'
import { StyleSheet, View } from 'react-native'

import { Button } from '@/components/button'
import { Icons } from '@/components/icons'
import { confirm } from '@/components/overlay'
import { pitchPro, usePlan } from '@/components/pro'
import { Screen, TopBar } from '@/components/screen'
import { Card, Empty, Rise, Rows, SkeletonRows } from '@/components/surfaces'
import { Label, Sub, Text, Title } from '@/components/text'
import { CategoryTile } from '@/components/tiles'
import { useRun } from '@/lib/actions'
import { localIsoDate, money, shortDate } from '@/lib/format'
import { trashState } from '@/lib/recap'

/** Deleted expenses, kept for 30 days: put one back, or delete it for good. */
export default function TrashScreen() {
  const today = localIsoDate()
  const rows = useQuery(api.trash.list)
  const restore = useMutation(api.trash.restore)
  const purge = useMutation(api.trash.purge)
  const { pending, run } = useRun()
  const { pro } = usePlan()
  const day = (ms: number) => shortDate(localIsoDate(new Date(ms)), today)

  return (
    <Screen>
      <TopBar backLabel="Back to spending" />
      <View style={styles.head}>
        <Title>Trash</Title>
        <Sub size={14} lineHeight={20} style={{ marginTop: 6 }}>
          {`Deleted expenses are kept for 30 days.${pro === false ? ' On Free you can restore them for the first 7.' : ''}`}
        </Sub>
      </View>
      {rows === undefined ? (
        <View style={styles.list}>
          <SkeletonRows />
        </View>
      ) : rows.length === 0 ? (
        <Empty icon={Icons.trash} title="Trash is empty" hint="Deleted expenses wait here in case you need them back." />
      ) : (
        <Rise index={1}>
          <Card style={styles.list}>
            <Rows>
              {rows.map((r) => {
                const state = trashState(r, Date.now())
                return (
                  <View key={r.id} style={styles.row}>
                    <CategoryTile category={r.category} customCategory={r.customCategory} />
                    <View style={styles.grow}>
                      <View style={styles.line}>
                        <Text weight={700} size={15.5} numberOfLines={1} style={{ flexShrink: 1 }}>
                          {r.description}
                        </Text>
                        <Text weight={800} size={15.5} tabular>
                          {money(r.amountCents, r.currency)}
                        </Text>
                      </View>
                      <Sub>{`${r.where ?? 'Personal'} · ${shortDate(r.date, today)}`}</Sub>
                      <Label>{`Deleted${r.deletedBy ? ` by ${r.deletedBy}` : ''} ${day(r.deletedAt)} · gone after ${day(r.expiresAt)}`}</Label>
                      <View style={styles.buttons}>
                        <Button
                          size="sm"
                          variant="tonal"
                          icon={state === 'pro' ? Icons.spark : Icons.undo}
                          disabled={pending}
                          accessibilityLabel={`Restore ${r.description}`}
                          onPress={() =>
                            state === 'pro'
                              ? pitchPro({ icon: Icons.undo, title: 'Restore it with Pro', body: 'On Free you can restore what you deleted in the last 7 days. Pro restores for all 30.' })
                              : run(() => restore({ trashId: r.id }), `Restored ${r.description}`)
                          }
                        >
                          {state === 'pro' ? 'Restore with Pro' : 'Restore'}
                        </Button>
                        <Button
                          size="sm"
                          variant="dangerTonal"
                          disabled={pending}
                          accessibilityLabel={`Delete ${r.description} for good`}
                          onPress={async () => {
                            const ok = await confirm({
                              title: `Delete “${r.description}” for good?`,
                              body: 'It and its receipt are deleted now. This can’t be undone.',
                              confirm: 'Delete',
                              destructive: true,
                            })
                            if (ok) await run(() => purge({ trashId: r.id }), 'Deleted for good')
                          }}
                        >
                          Delete
                        </Button>
                      </View>
                    </View>
                  </View>
                )
              })}
            </Rows>
          </Card>
          <Sub align="center" style={styles.foot}>
            Restoring puts the balances back too.
          </Sub>
        </Rise>
      )}
    </Screen>
  )
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  head: { paddingHorizontal: 20 },
  list: { marginTop: 16, marginHorizontal: 16 },
  row: { flexDirection: 'row', gap: 14, padding: 16 },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  buttons: { flexDirection: 'row', gap: 8, marginTop: 10 },
  foot: { paddingTop: 14, paddingHorizontal: 28 },
})
