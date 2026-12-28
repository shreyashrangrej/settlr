import { api } from '@settlr/backend/convex/_generated/api'
import { plural } from '@settlr/shared/format'
import { useMutation, useQuery } from 'convex/react'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { Button } from '@/components/button'
import { Checkbox } from '@/components/controls'
import { Icons } from '@/components/icons'
import { toast } from '@/components/overlay'
import { Screen, TopBar } from '@/components/screen'
import { Card, Empty, Rise, Row, Rows, Section, SkeletonRows } from '@/components/surfaces'
import { Sub, Text, Title } from '@/components/text'
import { Avatar, GroupTile, Tile } from '@/components/tiles'
import { errorText } from '@/lib/actions'
import { firstName } from '@/lib/format'

/** What a group's join link opens: say which member you are, or join as someone new. */
export default function JoinScreen() {
  const router = useRouter()
  const { token = '' } = useLocalSearchParams<{ token: string }>()
  const invite = useQuery(api.groups.invite, { token })
  const join = useMutation(api.groups.join)
  // '' is "someone new"; null until they've picked.
  const [pick, setPick] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Joined already, here or before: straight to the group.
  const mine = invite?.alreadyMember ? invite.groupId : null
  useEffect(() => {
    if (mine) router.replace(`/groups/${mine}`)
  }, [mine, router])

  if (invite === null) {
    return (
      <Screen>
        <TopBar close />
        <Empty icon={Icons.link} title="This invite link doesn’t work" hint="It may have been turned off. Ask for a new one." />
      </Screen>
    )
  }
  if (!invite || mine) {
    return (
      <Screen>
        <TopBar close />
        <View style={{ margin: 16 }}>
          <SkeletonRows count={3} />
        </View>
      </Screen>
    )
  }

  // Nobody left to be: they can only be someone new.
  const chosen = pick ?? (invite.open.length === 0 && !invite.full ? '' : null)
  const as = invite.open.find((m) => m.id === chosen)

  async function submit() {
    if (chosen === null) return
    setPending(true)
    setError(null)
    try {
      await join({ token, memberId: chosen || null })
      toast(`You’re in ${invite!.name}`)
      // The query now says you're a member, which opens the group.
    } catch (err) {
      setError(errorText(err))
      setPending(false)
    }
  }

  return (
    <Screen
      footer={
        <View style={{ gap: 10 }}>
          {error ? (
            <Text weight={700} size={13.5} color="owe" align="center" accessibilityRole="alert">
              {error}
            </Text>
          ) : null}
          <Button wide icon={Icons.check} loading={pending} disabled={chosen === null} onPress={submit}>
            {as ? `Join as ${firstName(as.name)}` : 'Join group'}
          </Button>
          <Button wide variant="neutral" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}>
            Not now
          </Button>
        </View>
      }
    >
      <TopBar close />
      <Rise index={0} style={styles.head}>
        <GroupTile id={invite.groupId} name={invite.name} size={76} radius={26} />
        <Sub size={14} style={{ marginTop: 16 }}>
          {invite.invitedBy ? `${firstName(invite.invitedBy)} invited you to` : 'You’re invited to'}
        </Sub>
        <Title align="center">{invite.name}</Title>
        <Sub style={{ marginTop: 6 }}>{`${plural(invite.memberCount, 'person', 'people')} · ${invite.currency}`}</Sub>
      </Rise>
      {invite.open.length > 0 ? <Section title="Are you one of them?" style={{ marginTop: 34 }} /> : <View style={{ height: 34 }} />}
      <Rise index={1}>
        <Card style={{ marginHorizontal: 16 }}>
          <Rows>
            {invite.open.map((m) => (
              <Row
                key={m.id}
                leading={<Avatar id={m.id} name={m.name} />}
                title={m.name}
                subtitle="Take over their expenses and balance"
                accessibilityLabel={`I’m ${m.name}`}
                end={<Checkbox checked={chosen === m.id} />}
                onPress={() => setPick(m.id)}
              />
            ))}
            {invite.full ? null : (
              <Row
                key="new"
                leading={<Tile hue="violet" radius={22} icon={Icons.userPlus} />}
                title="Someone new"
                subtitle="Join with nothing owed"
                accessibilityLabel="Someone new"
                end={<Checkbox checked={chosen === ''} />}
                onPress={() => setPick('')}
              />
            )}
          </Rows>
        </Card>
      </Rise>
      {invite.full ? (
        <Sub align="center" style={{ paddingTop: 14, paddingHorizontal: 28 }}>
          The group is full, so you can only join as someone already in it.
        </Sub>
      ) : null}
    </Screen>
  )
}

const styles = StyleSheet.create({ head: { alignItems: 'center', paddingHorizontal: 20, paddingTop: 10 } })
