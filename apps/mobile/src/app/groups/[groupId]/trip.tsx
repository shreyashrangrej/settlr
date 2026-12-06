import { api } from '@settlr/backend/convex/_generated/api'
import type { Id } from '@settlr/backend/convex/_generated/dataModel'
import { useMutation, useQuery } from 'convex/react'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { KeyboardAvoidingView } from 'react-native-keyboard-controller'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { Button } from '@/components/button'
import { DateField } from '@/components/date-field'
import { Icons } from '@/components/icons'
import { toast } from '@/components/overlay'
import { Screen, TopBar } from '@/components/screen'
import { Card, Empty, Section, SkeletonRows } from '@/components/surfaces'
import { Sub, Text, Title } from '@/components/text'
import { Avatar } from '@/components/tiles'
import { errorText } from '@/lib/actions'
import { useColors } from '@/theme'

type Stay = { from: string | null; to: string | null }

/**
 * A group's trip dates (its first and last day) and who was there when:
 * people who arrived late or left early only share the days they were
 * there. Only the group's owner edits them, as on the web.
 */
export default function TripDatesScreen() {
  const colors = useColors()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { groupId = '' } = useLocalSearchParams<{ groupId: string }>()
  const group = useQuery(api.groups.get, { groupId })
  const update = useMutation(api.groups.update)
  const [start, setStart] = useState<string | null>(null)
  const [end, setEnd] = useState<string | null>(null)
  const [stays, setStays] = useState<Record<string, Stay>>({})
  const [loaded, setLoaded] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!group || loaded) return
    setStart(group.startDate)
    setEnd(group.endDate)
    setStays(Object.fromEntries(group.members.map((m) => [m.id, { from: m.from ?? null, to: m.to ?? null }])))
    setLoaded(true)
  }, [group, loaded])

  if (group === null || (group && !group.isOwner)) {
    return (
      <Screen>
        <TopBar />
        <Empty icon={Icons.cal} title={group === null ? 'This group isn’t here' : 'Only the group’s owner sets its dates'} />
      </Screen>
    )
  }

  const stay = (id: string) => stays[id] ?? { from: null, to: null }
  const setStay = (id: string, patch: Partial<Stay>) => setStays((all) => ({ ...all, [id]: { ...stay(id), ...patch } }))

  async function save() {
    if (!group) return
    setError(null)
    if (Boolean(start) !== Boolean(end)) return setError('Give the trip both a first and a last day.')
    if (start && end && end < start) return setError('The trip can’t end before it starts.')
    setPending(true)
    try {
      await update({
        groupId: group.id as Id<'groups'>,
        name: group.name,
        currency: group.currency,
        // Stay dates only mean something on a trip.
        members: group.members.map((m) => ({
          id: m.id,
          name: m.name,
          from: start ? stay(m.id).from : null,
          to: start ? stay(m.id).to : null,
        })),
        startDate: start,
        endDate: end,
      })
      toast(start ? 'Trip dates saved' : 'It’s not a trip any more')
      router.back()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setPending(false)
    }
  }

  return (
    <KeyboardAvoidingView behavior="padding" style={styles.flex}>
      <Screen contentStyle={{ paddingBottom: 24 }}>
        <TopBar backLabel={group ? `Back to ${group.name}` : 'Back'} />
        <View style={styles.pad}>
          {group ? <Sub>{group.name}</Sub> : null}
          <Title style={{ marginTop: 6 }}>Trip dates</Title>
          <Sub style={{ marginTop: 6 }}>
            A trip shows each day’s spending and, once it’s over, nudges whoever owes and archives itself when everyone is square.
          </Sub>
        </View>
        {!group || !loaded ? (
          <View style={[styles.gutter, { marginTop: 18 }]}>
            <SkeletonRows count={3} />
          </View>
        ) : (
          <>
            <Card style={[styles.gutter, styles.card]}>
              <DateField label="First day" value={start} onChange={setStart} max={end} />
              <DateField label="Last day" value={end} onChange={setEnd} min={start} />
              {start || end ? (
                <Button
                  size="md"
                  variant="neutral"
                  onPress={() => {
                    setStart(null)
                    setEnd(null)
                  }}
                >
                  Not a trip
                </Button>
              ) : null}
            </Card>

            <Section title="Who was there when" style={{ marginTop: 24 }} />
            <Sub style={[styles.pad, { marginTop: -6, marginBottom: 10 }]}>
              Leave these empty for anyone there the whole time. New expenses are split between whoever was there that day.
            </Sub>
            {group.members.map((m) => (
              <Card key={m.id} style={[styles.gutter, styles.card, { marginTop: 10 }]}>
                <View style={styles.who}>
                  <Avatar id={m.id} name={m.name} me={m.id === group.meMemberId} size="sm" />
                  <Text weight={700} size={15} numberOfLines={1} style={styles.flex}>
                    {m.id === group.meMemberId ? 'You' : m.name}
                  </Text>
                </View>
                <DateField label={`${m.name} arrived`} value={stay(m.id).from} onChange={(from) => setStay(m.id, { from })} min={start} max={stay(m.id).to ?? end} placeholder="From the start" />
                <DateField label={`${m.name} left`} value={stay(m.id).to} onChange={(to) => setStay(m.id, { to })} min={stay(m.id).from ?? start} max={end} placeholder="To the end" />
              </Card>
            ))}
          </>
        )}
        {error ? (
          <Text weight={700} size={14} color="owe" style={[styles.pad, { marginTop: 14 }]} accessibilityRole="alert">
            {error}
          </Text>
        ) : null}
      </Screen>
      <View style={[styles.footer, { paddingBottom: insets.bottom + 14, backgroundColor: colors.bg }]}>
        <Button wide icon={Icons.check} onPress={save} loading={pending} disabled={!loaded} style={{ height: 56 }}>
          Save dates
        </Button>
      </View>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pad: { paddingHorizontal: 20 },
  gutter: { marginHorizontal: 16 },
  card: { marginTop: 18, padding: 16, gap: 10 },
  who: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  footer: { paddingHorizontal: 16, paddingTop: 12 },
})
