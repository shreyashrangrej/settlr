import { api } from '@settlr/backend/convex/_generated/api'
import type { Id } from '@settlr/backend/convex/_generated/dataModel'
import { isPending } from '@settlr/backend/optimistic'
import { shiftMonth } from '@settlr/shared/format'
import { FAMILY_RELATION_LABELS } from '@settlr/shared/schemas'
import { useMutation, useQuery } from 'convex/react'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { Button, IconButton } from '@/components/button'
import { CategoryBars } from '@/components/category-bars'
import { FindChips, FindSheet } from '@/components/find-sheet'
import { Icons } from '@/components/icons'
import { openExpense } from '@/components/ledger'
import { confirm, Sheet, SheetTitle, toast } from '@/components/overlay'
import { Screen, TopBar } from '@/components/screen'
import { Card, Empty, Rise, Row, RowEnd, Rows, Section, Skeleton, SkeletonRows } from '@/components/surfaces'
import { Label, Sub, Text } from '@/components/text'
import { Avatar, Badge, CategoryTile, Tile } from '@/components/tiles'
import { useRun } from '@/lib/actions'
import { totalsText } from '@/lib/family'
import { matching, NO_FIND, type Find } from '@/lib/find'
import { firstName, localIsoDate, money, monthName, shortDate } from '@/lib/format'
import { useColors } from '@/theme'

/** One family member: what you spent on them in a month, and their expenses. */
export default function FamilyMemberScreen() {
  const router = useRouter()
  const params = useLocalSearchParams<{ memberId: string; month?: string }>()
  const memberId = params.memberId ?? ''
  const today = localIsoDate()
  const thisMonth = today.slice(0, 7)
  const [month, setMonth] = useState(params.month && /^\d{4}-\d{2}$/.test(params.month) ? params.month : thisMonth)
  const [sheet, setSheet] = useState<'menu' | 'find' | null>(null)
  const [find, setFind] = useState<Find>(NO_FIND)
  const data = useQuery(api.family.member, { memberId, month })

  if (data === null) {
    return (
      <Screen>
        <TopBar />
        <Empty icon={Icons.family} title="This family member isn’t here" hint="They may have been removed." />
      </Screen>
    )
  }

  const member = data?.member
  const items = data ? matching(data.items, find) : []
  const main = data?.totals[0]
  const slices = data?.byCategory.filter((c) => c.currency === main?.currency) ?? []
  const first = member ? firstName(member.name) : ''
  const add = () => router.push({ pathname: '/add', params: { kind: 'personal', for: memberId } })

  return (
    <View style={styles.flex}>
      <Screen>
        <TopBar
          backLabel="Back to family"
          actions={
            <>
              <IconButton icon={Icons.search} label="Find and sort" onPress={() => setSheet('find')} />
              <IconButton icon={Icons.more} label="Family member options" onPress={() => setSheet('menu')} />
            </>
          }
        />
        {member === undefined ? (
          <View style={styles.center}>
            <Skeleton width={76} height={76} radius={38} />
            <Skeleton width={180} height={24} style={{ marginTop: 12 }} />
          </View>
        ) : (
          <Rise index={1} style={styles.center}>
            <Avatar id={member.id} name={member.name} size="lg" />
            <Text accessibilityRole="header" display weight={700} size={28} lineHeight={34} tracking={-0.03} align="center" style={{ marginTop: 12 }}>
              {member.name}
            </Text>
            <View style={{ marginTop: 8 }}>
              <Badge size="md" icon={Icons.family}>
                {`${FAMILY_RELATION_LABELS[member.relation]} · not split`}
              </Badge>
            </View>
          </Rise>
        )}

        <Rise index={2}>
          <Card style={styles.total}>
            <View style={styles.monthRow}>
              <IconButton icon={Icons.chevL} label="Previous month" size={34} iconSize={17} onPress={() => setMonth((m) => shiftMonth(m, -1))} />
              <Label>{`Spent in ${monthName(month, today)}`}</Label>
              <IconButton
                icon={Icons.chevR}
                label="Next month"
                size={34}
                iconSize={17}
                onPress={() => setMonth((m) => shiftMonth(m, 1))}
                disabled={month >= thisMonth}
              />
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
              accessibilityLabel="Spent this month"
            >
              {data ? totalsText(data.totals) || money(0, data.items[0]?.currency ?? 'INR') : ' '}
            </Text>
            <Sub align="center">
              {data ? (data.items.length === 1 ? '1 expense' : `${data.items.length} expenses`) : ' '}
            </Sub>
            <Button size="md" icon={Icons.plus} wide style={{ marginTop: 14 }} onPress={add}>
              Add expense
            </Button>
          </Card>
        </Rise>

        {main && slices.length > 1 ? (
          <Rise index={3}>
            <Card style={styles.breakdown}>
              <Text weight={800} size={15} style={{ marginBottom: 12 }}>
                By category
              </Text>
              <CategoryBars slices={slices} currency={main.currency} />
            </Card>
          </Rise>
        ) : null}
        <FindChips value={find} onChange={setFind} />

        <Section title={month === thisMonth ? 'This month' : monthName(month, today)} />
        <Rise index={3} style={styles.gutter}>
          {data === undefined ? (
            <SkeletonRows count={3} />
          ) : data.items.length === 0 ? (
            <Card>
              <Empty
                icon={Icons.family}
                title={`Nothing for ${first} yet`}
                hint={month === thisMonth ? `Add what you spend on ${first} and it adds up here.` : 'Nothing was added in this month.'}
                action={month === thisMonth ? 'Add expense' : undefined}
                onAction={add}
              />
            </Card>
          ) : items.length === 0 ? (
            <Card>
              <Empty icon={Icons.search} title="Nothing matches" hint="Try other words, or take a filter off." />
            </Card>
          ) : (
            <Card>
              <Rows>
                {items.map((e) => (
                  <Row
                    key={e.id}
                    leading={<CategoryTile category={e.category} customCategory={e.customCategory} />}
                    title={e.description}
                    subtitle={`${shortDate(e.date, today)}${e.recurring ? ' · repeats' : ''}`}
                    end={<RowEnd amount={money(e.amountCents, e.currency)} />}
                    pending={isPending(e.id)}
                    onPress={() => openExpense(router, { source: 'personal', id: e.id, date: e.date })}
                  />
                ))}
              </Rows>
            </Card>
          )}
          {data?.truncated ? <Sub style={{ marginTop: 10 }}>Showing the first {data.items.length} of the month.</Sub> : null}
        </Rise>
      </Screen>
      {member ? (
        <>
          <MemberMenu open={sheet === 'menu'} onClose={() => setSheet(null)} member={member} />
          <FindSheet open={sheet === 'find'} onClose={() => setSheet(null)} where={`${first}’s expenses`} value={find} onChange={setFind} count={data ? items.length : undefined} />
        </>
      ) : null}
    </View>
  )
}

function MemberMenu({
  open,
  onClose,
  member,
}: {
  open: boolean
  onClose: () => void
  member: { id: Id<'familyMembers'>; name: string; relation: keyof typeof FAMILY_RELATION_LABELS }
}) {
  const colors = useColors()
  const router = useRouter()
  const remove = useMutation(api.family.remove)
  const { run } = useRun()

  async function del() {
    onClose()
    const ok = await confirm({
      title: `Remove ${member.name}?`,
      body: 'Their expenses stay, as your own personal expenses.',
      confirm: 'Remove',
      destructive: true,
    })
    if (!ok) return
    const done = await run(() => remove({ memberId: member.id }))
    if (done !== undefined) {
      toast(`Removed ${member.name}`)
      router.back()
    }
  }

  return (
    <Sheet open={open} onClose={onClose} label="Family member options">
      <SheetTitle kicker={FAMILY_RELATION_LABELS[member.relation]}>{member.name}</SheetTitle>
      <View style={{ paddingVertical: 8 }}>
        <Row
          minHeight={56}
          leading={<Tile size={40} radius={13} icon={Icons.pen} iconSize={18} />}
          title="Edit"
          accessibilityLabel="Edit"
          subtitle="Name and who they are to you"
          titleSize={15}
          onPress={() => {
            onClose()
            router.push({ pathname: '/family/new', params: { id: member.id } })
          }}
        />
        <Row
          minHeight={56}
          leading={<Tile size={40} radius={13} bg={colors.oweSoft} fg={colors.owe} icon={Icons.trash} iconSize={18} />}
          title={`Remove ${firstName(member.name)}`}
          accessibilityLabel={`Remove ${firstName(member.name)}`}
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
  breakdown: { marginTop: 12, marginHorizontal: 16, paddingVertical: 16, paddingHorizontal: 18 },
  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
})
