import { api } from '@settlr/backend/convex/_generated/api'
import { plural } from '@settlr/shared/format'
import { useMutation, useQuery } from 'convex/react'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { Button } from '@/components/button'
import { Checkbox, Chip, ChipRow } from '@/components/controls'
import { Icons } from '@/components/icons'
import { confirm, toast } from '@/components/overlay'
import { Screen, TopBar } from '@/components/screen'
import { ShareSheet } from '@/components/share-sheet'
import { Card, Empty, Row, Rows, Section, SkeletonRows } from '@/components/surfaces'
import { Sub, Text, Title } from '@/components/text'
import { Avatar } from '@/components/tiles'
import { useRun } from '@/lib/actions'
import { SITE_URL } from '@/lib/auth-client'
import { firstName, localIsoDate, money, shortDate } from '@/lib/format'
import { useColors } from '@/theme'

/**
 * A bill the table is claiming: tap what you had (or, passing the phone
 * round, pick someone and tap theirs), share the link with whoever isn't
 * on Settlr, and save it as the group's expense once every item is claimed.
 */
export default function BillScreen() {
  const colors = useColors()
  const router = useRouter()
  const { token = '' } = useLocalSearchParams<{ token: string }>()
  const bill = useQuery(api.bills.get, { token })
  const claim = useMutation(api.bills.claim)
  const save = useMutation(api.bills.save)
  const remove = useMutation(api.bills.remove)
  const { run, pending } = useRun()
  const [who, setWho] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const today = localIsoDate()

  useEffect(() => {
    if (bill?.viewerMemberId && !who) setWho(bill.viewerMemberId)
  }, [bill, who])

  if (bill === null) {
    return (
      <Screen>
        <TopBar />
        <Empty icon={Icons.receipt} title="This bill is gone" hint="It may have been deleted, or saved and cleared." />
      </Screen>
    )
  }
  if (bill === undefined) {
    return (
      <Screen>
        <TopBar />
        <View style={[styles.gutter, { marginTop: 18 }]}>
          <SkeletonRows count={4} />
        </View>
      </Screen>
    )
  }

  const name = (id: string) => (id === bill.viewerMemberId ? 'You' : (bill.members.find((m) => m.id === id)?.name ?? 'Former member'))
  const m = (cents: number) => money(cents, bill.currency)
  const url = `${SITE_URL}/bill/${token}`

  async function del() {
    if (!bill) return
    const ok = await confirm({
      title: 'Delete this bill?',
      body: 'The link stops working and nothing is added to the group.',
      confirm: 'Delete',
      destructive: true,
    })
    if (!ok) return
    if ((await run(() => remove({ billId: bill.id }))) !== undefined) {
      toast('Bill deleted')
      router.back()
    }
  }

  return (
    <View style={styles.flex}>
      <Screen>
        <TopBar backLabel={`Back to ${bill.groupName}`} />
        <View style={styles.pad}>
          <Sub>
            {bill.groupName} · {shortDate(bill.date, today)} · {name(bill.paidBy) === 'You' ? 'you' : firstName(name(bill.paidBy))} paid
          </Sub>
          <View style={styles.titleRow}>
            <Title numberOfLines={2} style={styles.flex}>
              {bill.description}
            </Title>
            <Text display weight={800} size={24} tabular>
              {m(bill.totalCents)}
            </Text>
          </View>
        </View>

        {bill.saved ? (
          <Card style={[styles.gutter, styles.saved]}>
            <Icons.check color={colors.owed} size={18} />
            <Text weight={700} size={14.5} style={styles.flex} accessibilityRole="alert">
              Saved as an expense in {bill.groupName}
            </Text>
          </Card>
        ) : (
          <>
            <Text weight={700} size={13} color="muted" style={styles.label}>
              Claiming for
            </Text>
            <ChipRow>
              {bill.members.map((member) => (
                <Chip
                  key={member.id}
                  tone={who === member.id ? 'on' : 'neutral'}
                  selected={who === member.id}
                  leading={<Avatar id={member.id} name={member.name} me={member.id === bill.viewerMemberId} size="xs" />}
                  onPress={() => setWho(member.id)}
                  accessibilityLabel={`Claiming for ${name(member.id)}`}
                >
                  {member.id === bill.viewerMemberId ? 'You' : firstName(member.name)}
                </Chip>
              ))}
            </ChipRow>
          </>
        )}

        <Card style={[styles.gutter, { marginTop: 16, paddingVertical: 4 }]}>
          <Rows inset={58}>
            {bill.items.map((item, i) => {
              const mine = who !== null && item.memberIds.includes(who)
              return (
                <Row
                  key={i}
                  minHeight={60}
                  leading={<Checkbox checked={mine} />}
                  title={item.name}
                  subtitle={item.memberIds.length ? item.memberIds.map((id) => firstName(name(id))).join(', ') : 'Nobody yet'}
                  end={
                    <Text weight={800} size={15} tabular>
                      {m(item.amountCents)}
                    </Text>
                  }
                  accessibilityLabel={`${item.name}, ${m(item.amountCents)}, ${mine ? 'claimed' : 'not claimed'}`}
                  onPress={
                    bill.saved || !who
                      ? undefined
                      : () => run(() => claim({ token, itemIndex: i, memberId: who, claimed: !mine }))
                  }
                />
              )
            })}
            {bill.extraCents !== 0 ? (
              <Row
                minHeight={52}
                title={bill.extraCents > 0 ? 'Tax, tip and service' : 'Discount'}
                titleColor={colors.muted}
                subtitle="Shared by what each person had"
                end={
                  <Text weight={700} size={14.5} tabular color="muted">
                    {m(bill.extraCents)}
                  </Text>
                }
              />
            ) : null}
          </Rows>
        </Card>

        {Object.keys(bill.owed).length > 0 ? (
          <>
            <Section title="So far" style={{ marginTop: 22 }} />
            <Sub style={[styles.pad, { marginTop: -6, marginBottom: 10 }]}>
              {bill.unclaimed === 0 ? 'Every item is claimed.' : `${plural(bill.unclaimed, 'item')} still to claim.`}
            </Sub>
            <Card style={[styles.gutter, { paddingVertical: 4 }]}>
              <Rows inset={58}>
                {bill.members
                  .filter((member) => bill.owed[member.id])
                  .map((member) => (
                    <Row
                      key={member.id}
                      minHeight={52}
                      leading={<Avatar id={member.id} name={member.name} me={member.id === bill.viewerMemberId} size="sm" />}
                      title={name(member.id)}
                      titleSize={15}
                      end={
                        <Text weight={800} size={15} tabular>
                          {m(bill.owed[member.id]!)}
                        </Text>
                      }
                    />
                  ))}
              </Rows>
            </Card>
          </>
        ) : null}

        {!bill.saved ? (
          <View style={[styles.gutter, { marginTop: 18, gap: 10 }]}>
            <Button
              icon={Icons.check}
              disabled={bill.unclaimed > 0 || !bill.viewerMemberId}
              loading={pending}
              onPress={async () => {
                if ((await run(() => save({ billId: bill.id }))) !== undefined) {
                  toast(`Expense added to ${bill.groupName}`)
                  router.back()
                }
              }}
            >
              Save as expense
            </Button>
            <View style={styles.row}>
              <Button
                variant="outline"
                icon={Icons.send}
                style={styles.flex}
                onPress={() => setMessage(`Tap what you had on “${bill.description}” (${bill.groupName}): ${url}`)}
              >
                Share link
              </Button>
              {bill.viewerMemberId ? (
                <Button variant="dangerTonal" icon={Icons.trash} onPress={del} accessibilityLabel="Delete bill">
                  Delete
                </Button>
              ) : null}
            </View>
            <Sub align="center">
              {bill.unclaimed > 0
                ? 'Anyone with the link can claim, no sign-in needed. Save it once every item is claimed.'
                : 'Everything is claimed: save it to add the expense, split by what each person had.'}
            </Sub>
          </View>
        ) : null}
      </Screen>
      <ShareSheet
        open={message !== null}
        onClose={() => setMessage(null)}
        title="Share the bill"
        kicker={bill.description}
        hint="Whoever opens it picks who they are and taps what they had."
        text={message ?? ''}
        onChangeText={setMessage}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pad: { paddingHorizontal: 20 },
  gutter: { marginHorizontal: 16 },
  row: { flexDirection: 'row', gap: 8 },
  titleRow: { flexDirection: 'row', alignItems: 'baseline', gap: 12, marginTop: 6 },
  label: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 10 },
  saved: { marginTop: 16, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 10 },
})
