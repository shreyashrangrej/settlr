import { api } from '@settlr/backend/convex/_generated/api'
import type { Id } from '@settlr/backend/convex/_generated/dataModel'
import { CURRENCIES, type Currency } from '@settlr/shared/schemas'
import { useMutation, useQuery } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useRef, useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { KeyboardAvoidingView } from 'react-native-keyboard-controller'

import { Button, IconButton } from '@/components/button'
import { Chip, ChipRow, Field } from '@/components/controls'
import { Icons } from '@/components/icons'
import { Sheet, SheetTitle, toast } from '@/components/overlay'
import { Note } from '@/components/expense-sheets'
import { Screen, TopBar } from '@/components/screen'
import { Card, Empty, Row, Rows, Section, SkeletonRows } from '@/components/surfaces'
import { Label, Text } from '@/components/text'
import { Avatar, Badge } from '@/components/tiles'
import { useRun } from '@/lib/actions'
import { currencySymbol, firstName } from '@/lib/format'
import { MAX_MEMBERS, memberArgs, membersProblem, onLedger, type EditMember } from '@/lib/group'
import { useColors } from '@/theme'

type Group = NonNullable<FunctionReturnType<typeof api.groups.get>>
type Friends = FunctionReturnType<typeof api.friends.list>

/** Edit group: its name, currency and members. Only for whoever made it. */
export default function EditGroupScreen() {
  const { groupId = '' } = useLocalSearchParams<{ groupId: string }>()
  const group = useQuery(api.groups.get, { groupId })
  const friendOf = useQuery(api.groups.memberFriends, { groupId })
  const friends = useQuery(api.friends.list)
  if (group === null || (group && !group.isOwner)) {
    return (
      <Screen>
        <TopBar close title="Edit group" />
        <Empty icon={Icons.users} title={group ? 'Only the group’s creator can edit it' : 'This group isn’t here'} hint={group ? `You can still add expenses to ${group.name}.` : undefined} />
      </Screen>
    )
  }
  if (!group || !friendOf || !friends) {
    return (
      <Screen>
        <TopBar close title="Edit group" />
        <View style={{ margin: 16 }}>
          <SkeletonRows count={4} />
        </View>
      </Screen>
    )
  }
  return <EditGroup group={group} friendOf={friendOf} friends={friends} />
}

function EditGroup({ group, friendOf, friends }: { group: Group; friendOf: Record<string, string>; friends: Friends }) {
  const colors = useColors()
  const router = useRouter()
  const update = useMutation(api.groups.update)
  const { pending, run } = useRun()
  const [name, setName] = useState(group.name)
  const [currency, setCurrency] = useState<Currency>(group.currency)
  const [members, setMembers] = useState<Array<EditMember>>(() =>
    // Accounts stay as they are until you change one here.
    group.members.map((m) => ({ key: m.id, id: m.id, name: m.name, friendId: undefined })),
  )
  const [typed, setTyped] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const added = useRef(0)

  const saved = new Map(group.members.map((m) => [m.id as string, m]))
  const fixed = group.expenseCount > 0 || group.members.some((m) => (m.settledCents ?? 0) !== 0)
  const connected = friends.filter((f) => f.status === 'linked')
  /** The friend a member is, as it stands on this form. */
  const friendIdOf = (m: EditMember) => (m.friendId === undefined ? ((m.id && friendOf[m.id]) ?? null) : m.friendId)
  const used = new Set(members.map(friendIdOf).filter(Boolean))
  const names = new Set(members.map((m) => m.name.trim().toLowerCase()))
  const offered = friends.filter((f) => !used.has(f.id) && !names.has(f.name.toLowerCase())).slice(0, 12)
  const change = (key: string, patch: Partial<EditMember>) => setMembers((all) => all.map((m) => (m.key === key ? { ...m, ...patch } : m)))
  const picked = members.find((m) => m.key === editing)

  function add(memberName: string, friendId: string | null = null) {
    const next = [...members, { key: `new-${added.current++}`, name: memberName.trim(), friendId }]
    const problem = membersProblem(name || group.name, next)
    if (!memberName.trim()) return
    if (problem) return setError(problem)
    setMembers(next)
    setTyped('')
    setError(null)
  }

  async function save() {
    // A name typed but not added yet counts too.
    const all = typed.trim() ? [...members, { key: 'typed', name: typed.trim(), friendId: null }] : members
    const problem = membersProblem(name, all)
    if (problem) return setError(problem)
    setError(null)
    const done = await run(() =>
      update({
        groupId: group.id,
        name: name.trim(),
        currency,
        members: memberArgs(all).map((m) => ({ ...m, friendId: m.friendId as Id<'friends'> | null | undefined })),
      }),
    )
    if (done !== undefined) {
      toast('Group updated')
      router.back()
    }
  }

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Screen
        footer={
          <>
            {error ? (
              <Text weight={700} size={13.5} color="owe" align="center" style={{ paddingBottom: 10 }} accessibilityRole="alert">
                {error}
              </Text>
            ) : null}
            <Button wide icon={Icons.check} onPress={save} loading={pending}>
              Save changes
            </Button>
          </>
        }
      >
        <TopBar close title="Edit group" />
        <View style={styles.fields}>
          <Field label="Group name" value={name} onChangeText={setName} maxLength={60} />
          {fixed ? (
            <Field label="Currency" value={`${currencySymbol(currency)} ${currency}`} editable={false} hint="Fixed once the group has expenses." />
          ) : (
            <Text weight={700} size={13} color="muted">
              Currency
            </Text>
          )}
        </View>
        {fixed ? null : (
          <ChipRow style={{ marginTop: 8 }}>
            {CURRENCIES.map((c) => (
              <Chip key={c} tone={c === currency ? 'on' : 'neutral'} selected={c === currency} onPress={() => setCurrency(c)}>
                {`${currencySymbol(c)} ${c}`}
              </Chip>
            ))}
          </ChipRow>
        )}

        <Section title="Members" right={<Label>{`${members.length} of ${MAX_MEMBERS}`}</Label>} />
        <Card style={{ marginHorizontal: 16 }}>
          <Rows>
            {members.map((m) => {
              const before = m.id ? saved.get(m.id) : undefined
              const me = m.id === group.meMemberId
              const linked = m.friendId === undefined ? Boolean(before?.linked) : m.friendId !== null
              const invited = Boolean(before?.invited) && !linked
              return (
                <Row
                  key={m.key}
                  minHeight={62}
                  leading={<Avatar id={m.id ?? m.key} name={m.name || '?'} me={me} />}
                  title={me ? 'You' : m.name}
                  subtitle={me ? before?.name : linked ? 'On Settlr' : invited ? 'Hasn’t joined yet' : m.id ? 'Not on Settlr' : 'New'}
                  accessibilityLabel={me ? 'You' : `Edit ${m.name}`}
                  onPress={me ? undefined : () => setEditing(m.key)}
                  end={
                    me ? (
                      <Badge center tone="accent">You</Badge>
                    ) : linked ? (
                      <Badge center tone="owed" icon={Icons.verified}>
                        Linked
                      </Badge>
                    ) : invited ? (
                      <Badge center tone="warn" icon={Icons.clock}>
                        Invited
                      </Badge>
                    ) : (
                      <Icons.chevR color={colors.faint} size={18} />
                    )
                  }
                />
              )
            })}
          </Rows>
        </Card>

        {members.length < MAX_MEMBERS ? (
          <View style={styles.add}>
            <Field
              accessibilityLabel="Add a member"
              icon={Icons.userPlus}
              value={typed}
              onChangeText={setTyped}
              placeholder="Name or email"
              maxLength={254}
              returnKeyType="done"
              submitBehavior="submit"
              onSubmitEditing={() => add(typed)}
              right={typed.trim() ? <IconButton icon={Icons.plus} label="Add" size={40} iconSize={18} bg={colors.accent} color={colors.onAccent} onPress={() => add(typed)} /> : null}
            />
            {offered.length > 0 ? (
              <ChipRow style={{ marginHorizontal: -16 }}>
                {offered.map((f) => (
                  <Chip
                    key={f.id}
                    tone="line"
                    leading={<Avatar id={f.id} name={f.name} size="xs" />}
                    onPress={() => add(f.name, f.status === 'linked' ? f.id : null)}
                    accessibilityLabel={`Add ${f.name}`}
                  >
                    {firstName(f.name)}
                  </Chip>
                ))}
              </ChipRow>
            ) : null}
          </View>
        ) : null}
        <Note>Type an email to invite someone. Anyone with expenses or a payment here can’t be removed.</Note>
      </Screen>

      <MemberSheet
        key={editing ?? 'none'}
        member={picked ?? null}
        open={picked !== undefined}
        onClose={() => setEditing(null)}
        friendId={picked ? friendIdOf(picked) : null}
        // On Settlr, but not a friend of yours: they joined by link.
        otherAccount={Boolean(picked?.id && picked.friendId === undefined && saved.get(picked.id)?.linked && !friendOf[picked.id])}
        friends={connected.filter((f) => !used.has(f.id) || (picked && friendIdOf(picked) === f.id))}
        locked={Boolean(picked?.id && onLedger(saved.get(picked.id)!))}
        onChange={(patch) => picked && change(picked.key, patch)}
        onRemove={() => {
          setMembers((all) => all.filter((m) => m.key !== editing))
          setEditing(null)
        }}
      />
    </KeyboardAvoidingView>
  )
}

/** One member: their name, the friend's account they are, and taking them out. */
function MemberSheet({
  member,
  open,
  onClose,
  friendId,
  otherAccount,
  friends,
  locked,
  onChange,
  onRemove,
}: {
  member: EditMember | null
  open: boolean
  onClose: () => void
  friendId: string | null
  otherAccount: boolean
  friends: Friends
  locked: boolean
  onChange: (patch: Partial<EditMember>) => void
  onRemove: () => void
}) {
  const colors = useColors()
  const tick = <Icons.check color={colors.accent} size={20} />
  return (
    <Sheet open={open} onClose={onClose} label="Edit member">
      <SheetTitle kicker="Member">{member?.name || 'New member'}</SheetTitle>
      <ScrollView style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingTop: 16 }}>
        <View style={{ paddingHorizontal: 16 }}>
          <Field label="Name or email" value={member?.name ?? ''} maxLength={254} onChangeText={(name) => onChange({ name })} />
        </View>
        <Text weight={700} size={13} color="muted" style={{ paddingHorizontal: 20, paddingTop: 18, paddingBottom: 4 }}>
          On Settlr as
        </Text>
        {otherAccount ? <Row minHeight={56} leading={<Avatar name={member?.name ?? ''} size="sm" />} title="Their own account" subtitle="They joined by link" end={tick} /> : null}
        <Row
          minHeight={56}
          leading={<Icons.x color={colors.faint} size={22} />}
          title="Not on Settlr"
          end={!otherAccount && friendId === null ? tick : null}
          onPress={() => onChange({ friendId: null })}
        />
        {friends.map((f) => (
          <Row
            key={f.id}
            minHeight={56}
            leading={<Avatar id={f.id} name={f.name} size="sm" />}
            title={f.name}
            accessibilityLabel={`Link to ${f.name}`}
            end={friendId === f.id ? tick : null}
            onPress={() => onChange({ friendId: f.id })}
          />
        ))}
      </ScrollView>
      <View style={styles.sheetActions}>
        <Button variant="dangerTonal" icon={Icons.trash} disabled={locked} onPress={onRemove}>
          Remove
        </Button>
        <Button style={{ flex: 1 }} icon={Icons.check} onPress={onClose}>
          Done
        </Button>
      </View>
      {locked ? (
        <Label style={{ textAlign: 'center', paddingTop: 10, paddingHorizontal: 20 }}>They’re on an expense or a payment, so they stay.</Label>
      ) : null}
    </Sheet>
  )
}

const styles = StyleSheet.create({
  fields: { paddingHorizontal: 16, paddingTop: 4, gap: 16 },
  add: { marginTop: 12, marginHorizontal: 16, gap: 10 },
  sheetActions: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingTop: 16 },
})
