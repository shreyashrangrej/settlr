import { api } from '@settlr/backend/convex/_generated/api'
import { useQuery } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { Button } from '@/components/button'
import { Icons, type IconComponent } from '@/components/icons'
import { ListScreen } from '@/components/list-screen'
import { TopBar } from '@/components/screen'
import { Card, Empty, Row, SkeletonRows } from '@/components/surfaces'
import { Label, Text, Title } from '@/components/text'
import { Avatar, Tile } from '@/components/tiles'
import { activityLine } from '@/lib/group'
import { dayHeading, groupBy, localIsoDate, money, timeAgo } from '@/lib/format'
import { useKept } from '@/lib/list'
import type { Hue } from '@/theme'

type Item = FunctionReturnType<typeof api.groups.activity>[number]

const LOOK: Record<Item['kind'], [IconComponent, Hue]> = {
  expense_added: [Icons.plus, 'violet'],
  expense_updated: [Icons.pen, 'gray'],
  expense_deleted: [Icons.trash, 'red'],
  expense_restored: [Icons.undo, 'teal'],
  payment_added: [Icons.swap, 'green'],
  payment_deleted: [Icons.trash, 'red'],
  payment_confirmed: [Icons.check, 'green'],
  member_joined: [Icons.userPlus, 'violet'],
  comment: [Icons.msg, 'blue'],
  group_updated: [Icons.pen, 'gray'],
}

const PAGE = 50

/** Everything that happened in the group, newest first. */
export default function GroupActivityScreen() {
  const router = useRouter()
  const { groupId = '' } = useLocalSearchParams<{ groupId: string }>()
  const [limit, setLimit] = useState(PAGE)
  const group = useQuery(api.groups.get, { groupId })
  const loaded = useQuery(api.groups.activity, { groupId, limit })
  const list = useKept(loaded, groupId)
  const today = localIsoDate()
  const idOf = (name: string) => group?.members.find((m) => m.name === name)?.id

  return (
    <ListScreen
      header={
        <>
          <TopBar backLabel={group ? `Back to ${group.name}` : 'Back'} />
          <View style={styles.pad}>
            <Label>{group?.name ?? ' '}</Label>
            <Title>Activity</Title>
          </View>
          {list === undefined ? (
            <View style={{ margin: 16 }}>
              <SkeletonRows count={5} />
            </View>
          ) : list.length === 0 ? (
            <Card style={{ margin: 16 }}>
              <Empty icon={Icons.history} title="Nothing yet" hint="Expenses, payments, comments and people joining show up here." />
            </Card>
          ) : null}
        </>
      }
      sections={groupBy(list ?? [], (a) => localIsoDate(new Date(a.at))).map((d) => ({ key: d.key, title: dayHeading(d.key, today), items: d.items }))}
      keyOf={(a) => a.id}
      renderRow={(a) => {
        const [icon, hue] = LOOK[a.kind]
        const line = activityLine(a)
        // Its page, unless it's gone.
        const open = a.expenseId && a.kind !== 'expense_deleted' ? a.expenseId : null
        return (
          <Row
            minHeight={62}
            leading={<Avatar id={idOf(a.actorName)} name={a.actorName} size="sm" />}
            title={
              <Text weight={500} size={14.5} lineHeight={20} numberOfLines={3}>
                <Text weight={800} size={14.5}>
                  {line.who}
                </Text>
                {line.verb ? ` ${line.verb} ` : ' '}
                {line.verb && a.kind !== 'comment' ? (
                  <Text weight={800} size={14.5}>
                    {line.what}
                  </Text>
                ) : (
                  line.what
                )}
              </Text>
            }
            subtitle={[timeAgo(a.at), a.amountCents !== null && group ? money(a.amountCents, group.currency) : ''].filter(Boolean).join(' · ')}
            end={<Tile hue={hue} size={30} radius={10} icon={icon} iconSize={15} />}
            onPress={open ? () => router.push({ pathname: '/expense', params: { kind: 'group', id: open, parent: groupId } }) : undefined}
          />
        )
      }}
      footer={
        list && list.length >= limit ? (
          <Button variant="neutral" size="md" style={{ marginHorizontal: 16, marginTop: 14 }} loading={loaded === undefined} onPress={() => setLimit((l) => l + PAGE)}>
            Show more
          </Button>
        ) : undefined
      }
    />
  )
}

const styles = StyleSheet.create({ pad: { paddingHorizontal: 20 } })
