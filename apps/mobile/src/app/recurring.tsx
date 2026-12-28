import { api } from '@settlr/backend/convex/_generated/api'
import type { Id } from '@settlr/backend/convex/_generated/dataModel'
import type { Currency } from '@settlr/shared/schemas'
import { useMutation, useQuery } from 'convex/react'
import { useRouter } from 'expo-router'
import { StyleSheet, View } from 'react-native'

import { Button, IconButton } from '@/components/button'
import { Icons } from '@/components/icons'
import { confirm } from '@/components/overlay'
import { pitchPro, usePlan } from '@/components/pro'
import { Screen, TopBar } from '@/components/screen'
import { Card, Empty, Rise, Row, RowEnd, Rows, Section, SkeletonRows } from '@/components/surfaces'
import { Label, Sub, Text, Title } from '@/components/text'
import { CategoryTile } from '@/components/tiles'
import { useRun } from '@/lib/actions'
import { localIsoDate, money, shortDate } from '@/lib/format'
import { dueSoon, REPEAT_LABELS } from '@/lib/repeat'
import { useColors } from '@/theme'

/** Recurring expenses: what's coming, and pausing or stopping each one. */
export default function RecurringScreen() {
  const colors = useColors()
  const router = useRouter()
  const today = localIsoDate()
  const rows = useQuery(api.recurring.list)
  const setPaused = useMutation(api.recurring.setPaused)
  const remove = useMutation(api.recurring.remove)
  const { pending, run } = useRun()
  const { pro } = usePlan()
  const soon = dueSoon(rows ?? [], today)

  function add() {
    if (pro === false) {
      pitchPro({ icon: Icons.repeat, title: 'Repeat bills with Pro', body: 'Rent, Wi-Fi and subscriptions add themselves on the day, with the same split.' })
    } else router.push({ pathname: '/add', params: { repeat: '1' } })
  }

  async function stop(row: { id: string; description: string }) {
    const ok = await confirm({
      title: `Stop repeating “${row.description}”?`,
      body: 'What it already added stays. No new ones are added.',
      confirm: 'Stop',
      destructive: true,
      icon: Icons.repeat,
    })
    if (ok) await run(() => remove({ recurringId: row.id as Id<'recurring'> }), 'Stopped repeating')
  }

  return (
    <Screen
      footer={
        <Button wide icon={Icons.repeat} onPress={add}>
          Repeat something
        </Button>
      }
    >
      <TopBar />
      <View style={styles.pad}>
        <Title>Recurring</Title>
        <Sub size={14} lineHeight={20} style={{ marginTop: 6 }}>
          Bills Settlr adds for you on each date.
        </Sub>
      </View>
      {rows === undefined ? (
        <View style={{ marginTop: 16, marginHorizontal: 16 }}>
          <SkeletonRows />
        </View>
      ) : rows.length === 0 ? (
        <Empty icon={Icons.repeat} title="Nothing repeats yet" hint="When you add an expense, tap Repeat to have it added every week, month or year." />
      ) : (
        <>
          <Rise index={1}>
            <View style={[styles.hero, { backgroundColor: colors.hero }]}>
              <Text weight={600} size={13.5} color="heroDim">
                Next 30 days
              </Text>
              {soon.totals.length === 0 ? (
                <Text display weight={800} size={26} lineHeight={34} color="onHero">
                  Nothing due
                </Text>
              ) : (
                soon.totals.map(([currency, cents]) => (
                  <Text key={currency} display weight={800} size={soon.totals.length > 1 ? 28 : 40} lineHeight={soon.totals.length > 1 ? 34 : 46} tracking={-0.04} tabular color="onHero">
                    {money(cents, currency as Currency)}
                  </Text>
                ))
              )}
              <Text weight={600} size={13} color="heroDim" style={{ marginTop: 4 }}>
                {soon.first ? `${soon.count} ${soon.count === 1 ? 'bill' : 'bills'} · next is ${soon.first.description}, ${shortDate(soon.first.nextDate, today)}` : 'Paused ones don’t count.'}
              </Text>
            </View>
          </Rise>
          <Section title="Repeating" right={<Label>Whole amount</Label>} />
          <Rise index={2}>
            <Card style={{ marginHorizontal: 16 }}>
              <Rows>
                {rows.map((r) => (
                  <Row
                    key={r.id}
                    style={r.paused ? { opacity: 0.7 } : undefined}
                    leading={<CategoryTile category={r.category} customCategory={r.customCategory} />}
                    title={r.description}
                    subtitle={`${r.paused ? 'Paused · ' : ''}${REPEAT_LABELS[r.frequency]} · ${r.where ?? 'Personal'}`}
                    accessibilityLabel={`Stop repeating ${r.description}`}
                    onPress={() => stop(r)}
                    end={
                      <View style={styles.end}>
                        <RowEnd amount={money(r.amountCents, r.currency)} sub={r.nextDate <= today ? 'today' : shortDate(r.nextDate, today)} />
                        <IconButton
                          tone="neutral"
                          size={38}
                          iconSize={17}
                          icon={r.paused ? Icons.play : Icons.pause}
                          label={r.paused ? `Resume ${r.description}` : `Pause ${r.description}`}
                          disabled={pending}
                          onPress={() => run(() => setPaused({ recurringId: r.id, paused: !r.paused }))}
                        />
                      </View>
                    }
                  />
                ))}
              </Rows>
            </Card>
          </Rise>
          <Sub align="center" style={{ paddingTop: 14, paddingHorizontal: 28 }}>
            Tap one to stop it. What it already added stays.
          </Sub>
        </>
      )}
    </Screen>
  )
}

const styles = StyleSheet.create({
  pad: { paddingHorizontal: 20 },
  hero: { marginHorizontal: 16, marginTop: 16, borderRadius: 26, padding: 18 },
  end: { flexDirection: 'row', alignItems: 'center', gap: 10 },
})
