import { api } from '@settlr/backend/convex/_generated/api'
import type { Id } from '@settlr/backend/convex/_generated/dataModel'
import { isPending } from '@settlr/backend/optimistic'
import { plural } from '@settlr/shared/format'
import { tripDay } from '@settlr/shared/trip'
import { useMutation, useQuery } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useState, type ReactNode } from 'react'
import { Animated, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { Button, IconButton, usePressScale } from '@/components/button'
import { AmountSheet } from '@/components/amount-sheet'
import { Chip, ChipRow } from '@/components/controls'
import { ExportSheet } from '@/components/export-sheet'
import { FindChips, FindSheet } from '@/components/find-sheet'
import { GroupLinksSheet } from '@/components/group-links'
import { Icons, type IconComponent } from '@/components/icons'
import { pitchPro, ProBadge, usePlan } from '@/components/pro'
import { Stats } from '@/components/stats'
import { ripple } from '@/components/ripple'
import { effectOf, openExpense, SettledBar } from '@/components/ledger'
import { ListScreen } from '@/components/list-screen'
import { confirm, Sheet, SheetTitle, toast } from '@/components/overlay'
import { Screen, TopBar } from '@/components/screen'
import { Bar, Card, Empty, Rise, Row, RowEnd, Rows, Skeleton, SkeletonRows } from '@/components/surfaces'
import { Label, Sub, Text, Title } from '@/components/text'
import { AvatarStack, CategoryTile, GroupTile, Tile } from '@/components/tiles'
import { useRun } from '@/lib/actions'
import { byDate, findArgs, findKey, isFiltered, NO_FIND, type Find } from '@/lib/find'
import { budgetIdeas } from '@/lib/group'
import { dayHeading, firstName, groupBy, localIsoDate, money, shortDate } from '@/lib/format'
import { useKept } from '@/lib/list'
import { settledSections } from '@/lib/settled'
import { isTrip, tripHeadline } from '@/lib/trip'
import { tick } from '@/lib/haptics'
import { useColors, type Hue } from '@/theme'

const PAGE = 50

export default function GroupScreen() {
  const colors = useColors()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { groupId = '' } = useLocalSearchParams<{ groupId: string }>()
  const [limit, setLimit] = useState(PAGE)
  const [sheet, setSheet] = useState<'menu' | 'find' | 'links' | 'budget' | 'export' | null>(null)
  const [find, setFind] = useState<Find>(NO_FIND)
  // Settled history (every expense up to the last day nobody owed
  // anything) stays folded away until you open it.
  const [showSettled, setShowSettled] = useState(false)
  const { pro } = usePlan()
  const group = useQuery(api.groups.get, { groupId })
  const loaded = useQuery(api.groups.expenses, {
    groupId,
    ...findArgs(find),
    limit,
    settled: showSettled ? 'show' : 'hide',
  })
  // Kept while a filter's rows load, so the page doesn't jump under the sheet.
  const list = useKept(loaded, groupId)
  const settledThrough = list?.settledThrough ?? null
  const filtered = isFiltered(find)
  const people = group?.members.map((m) => ({ id: m.id as string, name: m.name, me: m.id === group.meMemberId }))

  function changeFind(next: Find) {
    setFind(next)
    if (findKey(next) !== findKey(find)) setLimit(PAGE)
  }

  /** Only the owner sets the budget, and only with Pro. */
  function openBudget() {
    if (pro === false && !group?.budgetCents) {
      setSheet(null)
      pitchPro({ icon: Icons.piggy, title: 'Group budgets come with Pro', body: 'Set a limit for the whole group and see what’s left as everyone adds expenses.' })
    } else setSheet('budget')
  }

  function openInsights() {
    if (pro === false) {
      pitchPro({ icon: Icons.chart, title: 'Insights come with Pro', body: 'Where the group’s money goes, who pays most, and how spending moves month to month.' })
    } else router.push(`/groups/${groupId}/insights`)
  }
  const today = localIsoDate()
  const fab = usePressScale()

  if (group === null) {
    return (
      <Screen>
        <TopBar />
        <Empty icon={Icons.users} title="This group isn’t here" hint="It may have been deleted, or you were taken out of it." />
      </Screen>
    )
  }

  const me = group?.members.find((m) => m.id === group.meMemberId)
  const myNet = me?.netCents ?? 0
  const name = (id: string) =>
    id === group?.meMemberId ? 'You' : (group?.members.find((m) => m.id === id)?.name ?? 'Former member')
  const plan = group?.settlements ?? []
  const payMe = plan.filter((s) => s.to === group?.meMemberId).map((s) => firstName(name(s.from)))
  const iPay = plan.filter((s) => s.from === group?.meMemberId).map((s) => firstName(name(s.to)))
  const planLine =
    myNet > 0 && payMe.length
      ? `${joinNames(payMe)} ${payMe.length === 1 ? 'pays' : 'pay'} you in the plan`
      : myNet < 0 && iPay.length
        ? `You pay ${joinNames(iPay)} in the plan`
        : 'Nobody owes you anything here'

  const header = (
    <>
      <TopBar
        backLabel="Back to groups"
        actions={
          <>
            <IconButton icon={Icons.search} label="Find and sort" onPress={() => setSheet('find')} />
            <IconButton icon={Icons.more} label="Group options" onPress={() => setSheet('menu')} />
          </>
        }
      />
      {group === undefined ? (
        <View style={styles.headLoading}>
          <Skeleton width={64} height={64} radius={22} />
          <View style={{ gap: 10, flex: 1 }}>
            <Skeleton width="60%" height={24} />
            <Skeleton width="40%" />
          </View>
        </View>
      ) : (
        <>
          <Rise index={1} style={styles.head}>
            <GroupTile id={group.id} name={group.name} size={64} radius={22} />
            <View style={styles.grow}>
              <Title numberOfLines={2}>{group.name}</Title>
              <Pressable
                accessibilityRole="link"
                accessibilityLabel={`Members: ${group.members.map((m) => (m.id === group.meMemberId ? 'you' : m.name)).join(', ')}`}
                hitSlop={8}
                onPress={() => router.push(`/groups/${group.id}/balances`)}
                style={styles.meta}
              >
                <AvatarStack
                  ring={colors.bg}
                  people={group.members.map((m) => ({ id: m.id, name: m.name, me: m.id === group.meMemberId }))}
                />
                <Sub>
                  {plural(group.members.length, 'person', 'people')} · {group.currency}
                </Sub>
              </Pressable>
            </View>
          </Rise>

          <Rise index={2}>
            <Card style={styles.balance}>
              <View style={styles.grow}>
                <Label>Your balance</Label>
                <View style={styles.balanceLine}>
                  <Text
                    display
                    weight={800}
                    size={30}
                    lineHeight={36}
                    tabular
                    color={myNet > 0 ? colors.owed : myNet < 0 ? colors.owe : colors.text}
                  >
                    {money(myNet, group.currency)}
                  </Text>
                  <Text weight={700} size={14} color={myNet > 0 ? colors.owed : myNet < 0 ? colors.owe : colors.muted}>
                    {myNet > 0 ? 'you’re owed' : myNet < 0 ? 'you owe' : 'all square'}
                  </Text>
                </View>
                <Sub style={{ marginTop: 2 }}>{planLine}</Sub>
              </View>
              {plan.length > 0 ? (
                <Button size="md" variant="contrast" onPress={() => router.push(`/groups/${group.id}/balances`)}>
                  Settle up
                </Button>
              ) : null}
            </Card>
          </Rise>

          {group.expenseCount > 0 ? (
            <Rise index={2}>
              <Stats
                items={[
                  { label: 'Total spent', value: money(group.totalCents, group.currency) },
                  { label: 'Expenses', value: String(group.expenseCount) },
                  { label: 'Per person', value: money(Math.round(group.totalCents / group.members.length), group.currency) },
                ]}
              />
            </Rise>
          ) : null}

          {group.budgetCents ? (
            <Rise index={2}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Group budget"
                disabled={!group.isOwner}
                onPress={openBudget}
                android_ripple={ripple(colors.text)}
                style={[styles.budget, { backgroundColor: colors.surface2 }]}
              >
                <View style={styles.budgetHead}>
                  <View style={styles.row}>
                    <Icons.piggy color={colors.text} size={15} />
                    <Text weight={700} size={13.5}>
                      {isTrip(group) ? 'Trip budget' : 'Budget'}
                    </Text>
                  </View>
                  <Text weight={700} size={13.5} tabular>
                    <Text weight={800} size={13.5} color={group.totalCents > group.budgetCents ? colors.owe : colors.owed}>
                      {group.totalCents > group.budgetCents
                        ? `${money(group.totalCents - group.budgetCents, group.currency)} over`
                        : `${money(group.budgetCents - group.totalCents, group.currency)} left`}
                    </Text>
                    <Text weight={600} size={13.5} color="muted">
                      {' '}
                      of {money(group.budgetCents, group.currency)}
                    </Text>
                  </Text>
                </View>
                <View style={{ marginTop: 8 }}>
                  <Bar value={group.totalCents / group.budgetCents} color={colors.accent} height={6} track={colors.surface3} />
                </View>
              </Pressable>
            </Rise>
          ) : null}

          {isTrip(group) ? (
            <Rise index={2}>
              <TripCard group={group} trip={group} today={today} />
            </Rise>
          ) : null}

          <Rise index={3} style={{ marginTop: 14 }}>
            <ChipRow>
              <Chip tone="line" icon={Icons.swap} onPress={() => router.push(`/groups/${group.id}/balances`)}>
                Balances
              </Chip>
              <Chip tone="line" icon={Icons.chart} onPress={openInsights}>
                Insights
              </Chip>
              <Chip tone="line" icon={Icons.history} onPress={() => router.push(`/groups/${group.id}/activity`)}>
                Activity
              </Chip>
              <Chip tone="line" icon={Icons.receipt} onPress={() => router.push({ pathname: '/bill/new', params: { groupId: group.id } })}>
                Split a bill
              </Chip>
              <Chip tone="line" icon={Icons.spark} onPress={() => router.push(`/groups/${group.id}/wrapped`)}>
                {isTrip(group) ? 'Trip Wrapped' : 'Wrapped'}
              </Chip>
            </ChipRow>
          </Rise>

          <OpenBills groupId={group.id} currency={group.currency} />
          <FindChips value={find} onChange={changeFind} people={people} />
        </>
      )}

      {list === undefined || group === undefined ? (
        <Rise index={4} style={[styles.gutter, styles.list]}>
          <SkeletonRows count={4} />
        </Rise>
      ) : list.items.length === 0 && settledThrough ? (
        <Rise index={4} style={[styles.gutter, styles.list]}>
          <SettledBar through={settledThrough} today={today} shown={false} alone onToggle={() => setShowSettled(true)} />
        </Rise>
      ) : list.items.length === 0 ? (
        <Rise index={4} style={[styles.gutter, styles.list]}>
          <Card>
            {filtered ? (
              <Empty icon={Icons.search} title="Nothing matches" hint="Try other words, or take a filter off." />
            ) : <Empty
              title="No expenses yet"
              hint="Add the first one and we'll split it."
              action="Add expense"
              onAction={() => router.push({ pathname: '/add', params: { kind: 'group', id: group.id } })}
            />}
          </Card>
        </Rise>
      ) : (
        <View style={styles.list} />
      )}
    </>
  )

  return (
    <View style={styles.flex}>
      <ListScreen
        contentStyle={{ paddingBottom: insets.bottom + 110 }}
        header={header}
        sections={
          !group || !list
            ? []
            : settledSections(list.items, (items) =>
                !byDate(find)
                  ? [{ key: find.sort, items }]
                  : groupBy(items, (e) => e.date).map((day) => ({ key: day.key, title: dayHeading(day.key, today), items: day.items })),
              )
        }
        keyOf={(e) => e.id}
        renderRow={(e) => (group ? <ExpenseRow expense={e} group={group} name={name} date={byDate(find) ? null : shortDate(e.date, today)} /> : null)}
        footer={
          list?.hasMore || (settledThrough && list && list.items.length > 0) ? (
            <View style={[styles.gutter, { marginTop: 14, gap: 14 }]}>
              {list?.hasMore ? (
                <Button variant="neutral" size="md" loading={loaded === undefined} onPress={() => setLimit((l) => l + PAGE)}>
                  Show more
                </Button>
              ) : null}
              {settledThrough && list && list.items.length > 0 ? (
                <SettledBar through={settledThrough} today={today} shown={showSettled} onToggle={() => setShowSettled((shown) => !shown)} />
              ) : null}
            </View>
          ) : undefined
        }
      />

      {group ? (
        <Animated.View style={[styles.fab, { bottom: insets.bottom + 22 }, fab.style]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Add expense to ${group.name}`}
            onPress={() => {
              tick()
              router.push({ pathname: '/add', params: { kind: 'group', id: group.id } })
            }}
            onPressIn={fab.onPressIn}
            onPressOut={fab.onPressOut}
            android_ripple={ripple(colors.onAccent, { strength: 0.24 })}
            style={[styles.fabInner, { backgroundColor: colors.accent, shadowColor: colors.accentInk }]}
          >
            <Icons.plus color={colors.onAccent} size={24} />
            <Text weight={800} size={16} color={colors.onAccent}>
              Add expense
            </Text>
          </Pressable>
        </Animated.View>
      ) : null}

      {group ? (
        <>
          <GroupMenu open={sheet === 'menu'} onClose={() => setSheet(null)} group={group} onOpen={(next) => (next === 'budget' ? openBudget() : setSheet(next))} pro={pro} />
          <FindSheet
            open={sheet === 'find'}
            onClose={() => setSheet(null)}
            where={group.name}
            value={find}
            onChange={changeFind}
            people={people}
            count={loaded?.items.length}
            hasMore={loaded?.hasMore}
          />
          <ExportSheet open={sheet === 'export'} onClose={() => setSheet(null)} name={group.name} to={today} groupId={group.id} what="Every expense and payment in the group" />
          {group.isOwner ? <GroupLinksSheet open={sheet === 'links'} onClose={() => setSheet(null)} group={group} /> : null}
          {group.isOwner ? <GroupBudgetSheet open={sheet === 'budget'} onClose={() => setSheet(null)} group={group} /> : null}
        </>
      ) : null}
    </View>
  )
}

type Expense = FunctionReturnType<typeof api.groups.expenses>['items'][number]

/** An expense in the group's list: who paid, and what it did to your balance. */
function ExpenseRow({
  expense: e,
  group,
  name,
  date,
}: {
  expense: Expense
  group: Group
  name: (memberId: string) => string
  /** Shown when there's no day heading above it. */
  date: string | null
}) {
  const colors = useColors()
  const router = useRouter()
  const youPaid = e.paidBy === group.meMemberId
  const effect = effectOf(youPaid, e.amountCents, e.owed[group.meMemberId] ?? 0)
  const people = Object.keys(e.owed).length
  return (
    <Row
      leading={<CategoryTile category={e.category} customCategory={e.customCategory} />}
      title={e.description}
      subtitle={`${date ? `${date} · ` : ''}${youPaid ? 'You' : firstName(name(e.paidBy))} paid ${money(e.amountCents, group.currency)}${people > 1 ? ` · ${people} people` : ''}`}
      end={
        effect ? (
          <RowEnd
            label={effect.label}
            amount={money(effect.cents, group.currency)}
            color={effect.tone === 'owed' ? colors.owed : effect.tone === 'owe' ? colors.owe : colors.muted}
          />
        ) : null
      }
      pending={isPending(e.id)}
      onPress={() => openExpense(router, { source: 'group', id: e.id, parentId: group.id, date: e.date })}
    />
  )
}

/** Trip mode: which day it is, today's spending against a daily budget, and each day's bar. */
function TripCard({ group, trip, today }: { group: Group; trip: { startDate: string; endDate: string }; today: string }) {
  const colors = useColors()
  const router = useRouter()
  const daily = useQuery(api.trips.daily, { groupId: group.id })
  const day = tripDay(trip, today)
  const todayCents = daily?.days.find((d) => d.date === today)?.cents ?? 0
  const budget = daily?.dailyBudgetCents ?? null
  const max = Math.max(1, budget ?? 0, ...(daily?.days.map((d) => d.cents) ?? []))
  return (
    <Card
      onPress={() => router.push(`/groups/${group.id}/wrapped`)}
      accessibilityLabel={`${tripHeadline(trip, today)}, open Trip Wrapped`}
      style={styles.trip}
    >
      <View style={styles.tripHead}>
        <Tile hue="teal" size={40} radius={13} icon={Icons.cal} iconSize={18} />
        <View style={styles.grow}>
          <Text weight={800} size={16}>
            {tripHeadline(trip, today)}
          </Text>
          <Sub numberOfLines={1}>
            {shortDate(trip.startDate, today)} – {shortDate(trip.endDate, today)}
            {budget ? ` · ${money(budget, group.currency)} a day` : ''}
          </Sub>
        </View>
        <Icons.chevR color={colors.faint} size={18} />
      </View>
      {day.phase === 'during' ? (
        <Text weight={700} size={14} tabular style={{ marginTop: 10 }}>
          {money(todayCents, group.currency)}
          <Text weight={600} size={14} color="muted">
            {' today'}
            {budget
              ? todayCents > budget
                ? `, ${money(todayCents - budget, group.currency)} over`
                : `, ${money(budget - todayCents, group.currency)} left`
              : ''}
          </Text>
        </Text>
      ) : null}
      {daily && daily.days.length <= 31 ? (
        <View style={styles.bars} accessibilityLabel={`Spending per day: ${money(daily.totalCents, group.currency)} in all`}>
          {daily.days.map((d) => (
            <View
              key={d.date}
              style={[
                styles.dayBar,
                {
                  height: `${Math.max(3, (d.cents / max) * 100)}%`,
                  backgroundColor:
                    budget && d.cents > budget ? colors.owe : d.date === today ? colors.accent : colors.surface3,
                },
              ]}
            />
          ))}
        </View>
      ) : null}
    </Card>
  )
}

/** Bills shared for the table to claim, until they're saved. */
function OpenBills({ groupId, currency }: { groupId: string; currency: Group['currency'] }) {
  const router = useRouter()
  const bills = useQuery(api.bills.open, { groupId })
  if (!bills?.length) return null
  return (
    <Rise index={3} style={{ marginTop: 14 }}>
      <Card style={[styles.gutter, { paddingVertical: 4 }]}>
        <Rows inset={74}>
          {bills.map((bill) => (
            <Row
              key={bill.id}
              leading={<Tile hue="amber" icon={Icons.receipt} />}
              title={bill.description}
              subtitle={`Being claimed · ${bill.claimedCount} of ${plural(bill.itemCount, 'item')}`}
              end={<RowEnd amount={money(bill.totalCents, currency)} />}
              onPress={() => router.push(`/bill/${bill.token}`)}
            />
          ))}
        </Rows>
      </Card>
    </Rise>
  )
}

function joinNames(names: Array<string>) {
  if (names.length <= 1) return names[0] ?? ''
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

type Group = NonNullable<FunctionReturnType<typeof api.groups.get>>

/** A limit for the whole group, like a trip's budget. */
function GroupBudgetSheet({ open, onClose, group }: { open: boolean; onClose: () => void; group: Group }) {
  const setBudget = useMutation(api.groups.setBudget)
  const { pending, run } = useRun()
  async function save(budgetCents: number | null) {
    const done = await run(() => setBudget({ groupId: group.id, budgetCents }), budgetCents === null ? 'Budget removed' : 'Budget saved')
    if (done !== undefined) onClose()
  }
  return (
    <AmountSheet
      open={open}
      onClose={onClose}
      title="Group budget"
      kicker={`${group.name} · Settlr Pro`}
      currency={group.currency}
      initial={group.budgetCents ?? undefined}
      hint={group.totalCents > 0 ? `${money(group.totalCents, group.currency)} spent so far` : undefined}
      note="Everyone in the group sees it. It doesn’t stop anyone adding an expense."
      ideas={budgetIdeas(group.totalCents)}
      busy={pending}
      saveLabel="Save budget"
      removeLabel={group.budgetCents ? 'Remove budget' : undefined}
      onSave={save}
      onRemove={() => save(null)}
    />
  )
}

/** ⋯: editing, inviting, the budget, a CSV, trip dates, and archive or delete. */
function GroupMenu({
  open,
  onClose,
  group,
  onOpen,
  pro,
}: {
  open: boolean
  onClose: () => void
  group: Group
  onOpen: (sheet: 'links' | 'budget' | 'export') => void
  pro: boolean | null
}) {
  const colors = useColors()
  const router = useRouter()
  const setArchived = useMutation(api.groups.setArchived)
  const remove = useMutation(api.groups.remove)
  const { run } = useRun()
  const id = group.id as Id<'groups'>
  const left = group.budgetCents === null ? 0 : group.budgetCents - group.totalCents

  async function archive() {
    onClose()
    await run(
      () => setArchived({ groupId: id, archived: !group.archived }),
      group.archived ? 'Group moved back to your list' : 'Group archived',
    )
  }

  async function del() {
    onClose()
    const ok = await confirm({
      title: `Delete “${group.name}”?`,
      body: 'Every expense and payment in it is deleted for everyone. This can’t be undone.',
      confirm: 'Delete',
      destructive: true,
    })
    if (!ok) return
    const done = await run(() => remove({ groupId: id }))
    if (done !== undefined) {
      toast(`Deleted ${group.name}`)
      router.back()
    }
  }

  const go = (path: 'edit' | 'trip' | 'wrapped') => () => {
    onClose()
    router.push(`/groups/${group.id}/${path}`)
  }
  const item = (icon: IconComponent, hue: Hue, title: string, subtitle: string, onPress: () => void, end?: ReactNode) => (
    <Row
      minHeight={58}
      leading={<Tile hue={hue} size={40} radius={13} icon={icon} iconSize={18} />}
      title={title}
      subtitle={subtitle}
      titleSize={15}
      accessibilityLabel={title}
      end={end ?? <Icons.chevR color={colors.faint} size={18} />}
      onPress={onPress}
    />
  )

  return (
    <Sheet open={open} onClose={onClose} label="Group options">
      <SheetTitle kicker={`${plural(group.members.length, 'person', 'people')} · ${group.currency}`}>{group.name}</SheetTitle>
      <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ paddingVertical: 8, paddingHorizontal: 4 }}>
        {group.isOwner ? (
          <>
            {item(Icons.pen, 'gray', 'Edit name and members', 'Rename, add or remove people', go('edit'))}
            {item(
              Icons.link,
              'violet',
              'Invite and share',
              group.inviteToken ? 'Join link is on' : 'Let people join with a link',
              () => onOpen('links'),
            )}
            {item(
              Icons.piggy,
              'green',
              'Group budget',
              group.budgetCents === null
                ? 'A limit for the whole group'
                : `${money(group.budgetCents, group.currency)} · ${money(left, group.currency)} ${left < 0 ? 'over' : 'left'}`,
              () => onOpen('budget'),
              pro === false ? <ProBadge /> : undefined,
            )}
          </>
        ) : null}
        {item(Icons.download, 'teal', 'Export CSV', 'Every expense and payment', () => onOpen('export'))}
        {group.isOwner ? (
          <>
            {item(Icons.cal, 'blue', 'Trip dates', isTrip(group) ? 'And who was there when' : 'Make it a trip: day by day spending', go('trip'))}
            {item(
              Icons.archive,
              'gray',
              group.archived ? 'Unarchive group' : 'Archive group',
              group.archived ? 'Put it back in your list' : 'Hides it from your list and totals',
              archive,
              <View />,
            )}
            <Row
              minHeight={58}
              leading={<Tile size={40} radius={13} bg={colors.oweSoft} fg={colors.owe} icon={Icons.trash} iconSize={18} />}
              title="Delete group"
              subtitle="For everyone"
              accessibilityLabel="Delete group"
              titleColor={colors.owe}
              titleSize={15}
              onPress={del}
            />
          </>
        ) : null}
      </ScrollView>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  list: { marginTop: 18 },
  flex: { flex: 1 },
  grow: { flex: 1, minWidth: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  gutter: { marginHorizontal: 16 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 20, paddingTop: 4 },
  headLoading: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 20, paddingTop: 4 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 6 },
  balance: {
    marginTop: 20,
    marginHorizontal: 16,
    paddingVertical: 16,
    paddingLeft: 18,
    paddingRight: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  balanceLine: { flexDirection: 'row', alignItems: 'baseline', gap: 8, marginTop: 2 },
  budget: { overflow: 'hidden', marginTop: 10, marginHorizontal: 16, paddingVertical: 12, paddingHorizontal: 16, borderRadius: 20 },
  budgetHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  fab: { position: 'absolute', right: 16 },
  fabInner: {
    height: 58,
    paddingLeft: 18,
    paddingRight: 24,
    borderRadius: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    shadowOpacity: 0.32,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 10 },
    elevation: 10,
    overflow: 'hidden',
  },
  trip: { marginTop: 10, marginHorizontal: 16, paddingVertical: 14, paddingHorizontal: 16 },
  tripHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 3, height: 44, marginTop: 12 },
  dayBar: { flex: 1, borderRadius: 3 },
})
