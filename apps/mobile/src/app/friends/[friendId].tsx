import { api } from '@settlr/backend/convex/_generated/api'
import type { Id } from '@settlr/backend/convex/_generated/dataModel'
import { isPending } from '@settlr/backend/optimistic'
import type { Currency } from '@settlr/shared/schemas'
import { useMutation, useQuery } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useState, type ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'

import { Button, IconButton } from '@/components/button'
import { FindChips, FindSheet } from '@/components/find-sheet'
import { Icons } from '@/components/icons'
import { openExpense, PaymentTile, SettledBar } from '@/components/ledger'
import { ListScreen } from '@/components/list-screen'
import { usePayRequest } from '@/components/pay-request'
import { PaymentSheet, type FriendPayment } from '@/components/payment-sheet'
import { pitchPro, usePlan } from '@/components/pro'
import { Stats } from '@/components/stats'
import { confirm, Sheet, SheetTitle, toast } from '@/components/overlay'
import { Screen, TopBar } from '@/components/screen'
import { Card, Empty, Rise, Row, RowEnd, Skeleton, SkeletonRows } from '@/components/surfaces'
import { Label, Sub, Text } from '@/components/text'
import { Avatar, Badge, CategoryTile, GroupTile, Tile } from '@/components/tiles'
import { UpiIdSheet } from '@/components/upi'
import { useRun } from '@/lib/actions'
import { byDate, findArgs, findKey, isFiltered, NO_FIND, type Find } from '@/lib/find'
import { usePrefs } from '@/lib/prefs'
import { firstName, groupBy, localIsoDate, money, monthName, shortDate, signedMoney } from '@/lib/format'
import { useKept } from '@/lib/list'
import { settledSections } from '@/lib/settled'
import { methodName } from '@/lib/payment-method'
import { useColors } from '@/theme'

const PAGE = 50

export default function FriendScreen() {
  const colors = useColors()
  const router = useRouter()
  const { friendId = '' } = useLocalSearchParams<{ friendId: string }>()
  const [limit, setLimit] = useState(PAGE)
  const [sheet, setSheet] = useState<'menu' | 'find' | 'upi' | 'payment' | null>(null)
  const [find, setFind] = useState<Find>(NO_FIND)
  // Settled history (everything up to the last day you were square) stays
  // folded away until you open it.
  const [showSettled, setShowSettled] = useState(false)
  const [payment, setPayment] = useState<FriendPayment | null>(null)
  const { pro } = usePlan()
  const friend = useQuery(api.friends.get, { friendId })
  const overview = useQuery(api.friends.overview, { friendId })
  const summary = useQuery(api.friends.summary, { friendId })
  const { paidBy, ...args } = findArgs(find)
  const loaded = useQuery(api.friends.entries, {
    friendId,
    ...args,
    paidBy: paidBy as '' | 'me' | 'friend',
    limit,
    settled: showSettled ? 'show' : 'hide',
  })
  const entries = useKept(loaded, friendId)
  const settledThrough = entries?.settledThrough ?? null
  const remind = useMutation(api.friends.remind)
  const settleEverything = useMutation(api.friends.settleEverything)
  const { run, pending } = useRun()
  const today = localIsoDate()
  const prefs = usePrefs()
  const request = usePayRequest()

  if (friend === null) {
    return (
      <Screen>
        <TopBar />
        <Empty icon={Icons.user} title="This friend isn’t here" hint="They may have been removed." />
      </Screen>
    )
  }

  const first = friend ? firstName(friend.name) : ''
  const balances = (Object.entries(friend?.balances ?? {}) as Array<[Currency, number]>)
    .filter(([, c]) => c !== 0)
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
  const [main, ...others] = balances
  const [currency, cents] = main ?? [undefined, 0]
  const DirIcon = cents > 0 ? Icons.in : Icons.out
  // Someone on Settlr gets a notification; anyone else an email (Pro).
  const byEmail = friend?.status !== 'linked' && Boolean(friend?.email)
  const canRemind = (friend?.status === 'linked' || byEmail) && cents > 0 && (friend?.canRemindAt ?? 0) <= Date.now()
  const people = friend
    ? [
        { id: 'me', name: 'You', me: true },
        { id: 'friend', name: friend.name, me: false },
      ]
    : undefined
  const totals = summary?.totals ?? []
  const lead = totals[0]
  const count = totals.reduce((n, t) => n + t.count, 0)

  function changeFind(next: Find) {
    setFind(next)
    if (findKey(next) !== findKey(find)) setLimit(PAGE)
  }

  async function sendReminder() {
    if (!friend) return
    if (byEmail && pro === false) {
      pitchPro({ icon: Icons.mail, title: 'Email reminders come with Pro', body: `${first} isn’t on Settlr, so the reminder goes to ${friend.email}, with what they owe you.` })
      return
    }
    const how = await run(() => remind({ friendId: friend.id }))
    if (how) toast(how === 'email' ? `Reminder emailed to ${first}` : `Reminded ${first}`)
  }
  const across = (Object.entries(overview?.totals ?? {}) as Array<[Currency, number]>).find(([c]) =>
    overview?.groups.some((g) => g.currency === c),
  )
  async function everything() {
    if (!across || !friend) return
    const [c, total] = across
    const ok = await confirm({
      title: `Settle everything with ${first}?`,
      body: `Records payments for ${money(total, c)} across your ledger and the groups you share, so you're square everywhere in ${c}.`,
      confirm: 'Settle everything',
      icon: Icons.layers,
    })
    if (!ok) return
    const paid = await run(() => settleEverything({ friendId: friend.id, currency: c, date: today }))
    if (paid) toast(`All square with ${first} · ${paid === 1 ? '1 payment' : `${paid} payments`} recorded`)
  }

  const header = (
    <>
      <TopBar
        backLabel="Back to friends"
        actions={
          <>
            <IconButton icon={Icons.search} label="Find and sort" onPress={() => setSheet('find')} />
            <IconButton icon={Icons.more} label="Friend options" onPress={() => setSheet('menu')} />
          </>
        }
      />
      {friend === undefined ? (
        <View style={styles.center}>
          <Skeleton width={76} height={76} radius={38} />
          <Skeleton width={180} height={24} style={{ marginTop: 12 }} />
        </View>
      ) : (
        <>
          <Rise index={1} style={styles.center}>
            <Avatar id={friend.id} name={friend.name} size="lg" />
            <Text accessibilityRole="header" display weight={700} size={28} lineHeight={34} tracking={-0.03} align="center" style={{ marginTop: 12 }}>
              {friend.name}
            </Text>
            <View style={{ marginTop: 8 }}>
              {friend.status === 'linked' ? (
                <Badge tone="accent" size="md" icon={Icons.verified}>
                  Shared ledger · you both see it
                </Badge>
              ) : friend.status === 'pending' ? (
                <Badge tone="warn" size="md" icon={Icons.clock}>
                  Friend request sent
                </Badge>
              ) : (
                <Badge size="md">{friend.email ? 'Request declined' : 'Only you see this ledger'}</Badge>
              )}
            </View>
          </Rise>

          <Rise index={2}>
            <Card style={styles.balance}>
              <View style={[styles.row, { justifyContent: 'center' }]}>
                {cents !== 0 ? <DirIcon color={cents > 0 ? colors.owed : colors.owe} size={15} /> : null}
                <Label>{cents > 0 ? `${first} owes you` : cents < 0 ? `You owe ${first}` : 'All square'}</Label>
              </View>
              <Text
                display
                weight={800}
                size={46}
                lineHeight={52}
                tracking={-0.04}
                tabular
                align="center"
                color={cents > 0 ? colors.owed : cents < 0 ? colors.owe : colors.text}
                style={{ marginTop: 2 }}
              >
                {money(cents, currency ?? prefs.currency)}
              </Text>
              {others.length > 0 ? (
                <Sub align="center" weight={700}>
                  and {others.map(([c, v]) => signedMoney(v, c)).join(', ')}
                </Sub>
              ) : null}
              <View style={styles.buttons}>
                <Button
                  size="md"
                  variant="contrast"
                  icon={Icons.swap}
                  style={styles.grow}
                  onPress={() => router.push({ pathname: '/settle', params: { kind: 'friend', id: friend.id, currency: currency ?? '' } })}
                >
                  Settle up
                </Button>
                <Button
                  size="md"
                  icon={Icons.plus}
                  style={styles.grow}
                  onPress={() => router.push({ pathname: '/add', params: { kind: 'friend', id: friend.id } })}
                >
                  Add expense
                </Button>
              </View>
              {cents > 0 && currency ? (
                <View style={[styles.buttons, { marginTop: 8 }]}>
                  <Button
                    size="md"
                    variant="outline"
                    icon={Icons.msg}
                    style={styles.grow}
                    accessibilityLabel={`Request ${money(cents, currency)} from ${friend.name}`}
                    onPress={() => request.start({ kind: 'friend', friendId: friend.id }, friend.name, cents, currency)}
                  >
                    Request
                  </Button>
                  {canRemind ? (
                    <Button
                      size="md"
                      variant="outline"
                      icon={byEmail ? Icons.mail : Icons.bellRing}
                      style={styles.grow}
                      loading={pending}
                      accessibilityLabel={byEmail ? `Remind ${first} by email` : `Remind ${first}`}
                      onPress={sendReminder}
                    >
                      Remind
                    </Button>
                  ) : null}
                </View>
              ) : null}
            </Card>
          </Rise>

          {lead ? (
            <Rise index={2}>
              <Stats
                items={[
                  { label: 'Shared', value: money(lead.totalCents, lead.currency) },
                  { label: 'Your share', value: money(lead.shareCents, lead.currency) },
                  { label: 'Expenses', value: String(count) },
                  { label: 'Average', value: money(Math.round(lead.totalCents / lead.count), lead.currency) },
                ]}
              />
            </Rise>
          ) : null}

          {across && overview && overview.groups.length > 0 ? (
            <Rise index={3}>
              <Card style={styles.across}>
                <View style={styles.acrossHead}>
                  <Tile hue="violet" size={40} radius={13} icon={Icons.layers} iconSize={18} />
                  <View style={styles.grow}>
                    <Text weight={700} size={15}>
                      Across everything
                    </Text>
                    <Sub>
                      {across[1] > 0 ? `${first} owes you ` : across[1] < 0 ? `You owe ${first} ` : 'It evens out'}
                      {across[1] !== 0 ? (
                        <Text weight={800} size={13} tabular color={across[1] > 0 ? colors.owed : colors.owe}>
                          {money(across[1], across[0])}
                        </Text>
                      ) : null}
                    </Sub>
                  </View>
                  <Button size="sm" variant="tonal" loading={pending} accessibilityLabel="Settle everything" onPress={everything}>
                    Settle all
                  </Button>
                </View>
                {balances.map(([c, v]) => (
                  <AcrossRow
                    key={c}
                    leading={<Avatar id={friend.id} name={friend.name} size="xs" />}
                    title="Just you two"
                    cents={v}
                    currency={c}
                    onPress={() => router.push({ pathname: '/settle', params: { kind: 'friend', id: friend.id, currency: c } })}
                  />
                ))}
                {overview.groups.map((g) => (
                  <AcrossRow
                    key={g.groupId}
                    leading={<GroupTile id={g.groupId} name={g.name} size={30} radius={10} />}
                    title={g.name}
                    cents={g.cents}
                    currency={g.currency}
                    onPress={() =>
                      router.push({
                        pathname: '/settle',
                        params: {
                          kind: 'group',
                          id: g.groupId,
                          from: g.cents > 0 ? g.them : g.me,
                          to: g.cents > 0 ? g.me : g.them,
                          amount: String(Math.abs(g.cents)),
                        },
                      })
                    }
                  />
                ))}
              </Card>
            </Rise>
          ) : null}
          <FindChips value={find} onChange={changeFind} people={people} />
        </>
      )}

      {entries === undefined || friend === undefined ? (
        <Rise index={4} style={[styles.gutter, { marginTop: 20 }]}>
          <SkeletonRows count={3} />
        </Rise>
      ) : entries.items.length === 0 && settledThrough ? (
        <Rise index={4} style={[styles.gutter, { marginTop: 20 }]}>
          <SettledBar through={settledThrough} today={today} shown={false} alone onToggle={() => setShowSettled(true)} />
        </Rise>
      ) : entries.items.length === 0 ? (
        <Rise index={4} style={[styles.gutter, { marginTop: 20 }]}>
          <Card>
            {isFiltered(find) ? (
              <Empty icon={Icons.search} title="Nothing matches" hint="Try other words, or take a filter off." />
            ) : (
              <Empty
                title="Nothing here yet"
                hint={`Add an expense with ${first} and we'll keep the balance.`}
                action="Add expense"
                onAction={() => router.push({ pathname: '/add', params: { kind: 'friend', id: friend.id } })}
              />
            )}
          </Card>
        </Rise>
      ) : (
        <View style={{ height: 10 }} />
      )}
    </>
  )

  return (
    <View style={styles.flex}>
      <ListScreen
        header={header}
        sections={
          !friend || !entries
            ? []
            : settledSections(entries.items, (items) =>
                !byDate(find)
                  ? [{ key: find.sort, items }]
                  : groupBy(items, (e) => e.date.slice(0, 7)).map((m) => ({ key: m.key, title: monthName(m.key, today), items: m.items })),
              )
        }
        keyOf={(e) => e.id}
        renderRow={(e) =>
          friend ? (
            <EntryRow
              entry={e}
              friend={friend}
              today={today}
              onPayment={(p) => {
                setPayment(p)
                setSheet('payment')
              }}
            />
          ) : null
        }
        footer={
          entries?.hasMore || (settledThrough && entries && entries.items.length > 0) ? (
            <View style={[styles.gutter, { marginTop: 14, gap: 14 }]}>
              {entries?.hasMore ? (
                <Button variant="neutral" size="md" loading={loaded === undefined} onPress={() => setLimit((l) => l + PAGE)}>
                  Show more
                </Button>
              ) : null}
              {settledThrough && entries && entries.items.length > 0 ? (
                <SettledBar through={settledThrough} today={today} shown={showSettled} onToggle={() => setShowSettled((shown) => !shown)} />
              ) : null}
            </View>
          ) : undefined
        }
      />
      {friend ? (
        <>
          <FriendMenu open={sheet === 'menu'} onClose={() => setSheet(null)} friend={friend} onUpi={() => setSheet('upi')} />
          <UpiIdSheet open={sheet === 'upi'} onClose={() => setSheet(null)} friend={friend} />
          <PaymentSheet open={sheet === 'payment'} onClose={() => setSheet(null)} payment={payment} friend={{ name: friend.name, linked: friend.status === 'linked' }} />
          <FindSheet
            open={sheet === 'find'}
            onClose={() => setSheet(null)}
            where={friend.name}
            value={find}
            onChange={changeFind}
            people={people}
            count={loaded?.items.length}
            hasMore={loaded?.hasMore}
          />
        </>
      ) : null}
      {request.sheet}
    </View>
  )
}

type Entry = FunctionReturnType<typeof api.friends.entries>['items'][number]

/** One place you both owe or are owed in, which opens Settle up for it. */
function AcrossRow({ leading, title, cents, currency, onPress }: { leading: ReactNode; title: string; cents: number; currency: Currency; onPress: () => void }) {
  const colors = useColors()
  return (
    <Row
      minHeight={48}
      leading={leading}
      title={title}
      titleSize={14.5}
      accessibilityLabel={`Settle up in ${title}: ${signedMoney(cents, currency)}`}
      onPress={onPress}
      end={
        <View style={styles.row}>
          <Text weight={800} size={14.5} tabular color={cents > 0 ? colors.owed : colors.owe}>
            {signedMoney(cents, currency)}
          </Text>
          <Icons.chevR color={colors.faint} size={16} />
        </View>
      }
    />
  )
}

/** An expense or a payment in the ledger with a friend. */
function EntryRow({ entry: e, friend, today, onPayment }: { entry: Entry; friend: { id: string; name: string }; today: string; onPayment: (payment: FriendPayment) => void }) {
  const colors = useColors()
  const router = useRouter()
  const answer = useMutation(api.friends.answerPayment)
  const { run } = useRun()
  const first = firstName(friend.name)
  if (e.kind === 'payment') {
    const incoming = e.paidBy === 'friend'
    const when = `${shortDate(e.date, today)}${e.paymentMethod ? ` · ${methodName(e.paymentMethod)}` : ''}`
    return (
      <Row
        leading={<PaymentTile incoming={incoming} />}
        title={incoming ? `${first} paid you` : `You paid ${first}`}
        subtitle={
          e.canConfirm ? (
            <View style={{ gap: 8 }}>
              <Text weight={700} size={13} color={colors.warn}>
                {`${when} · did you get it?`}
              </Text>
              <View style={styles.row}>
                <Button size="sm" variant="contrast" icon={Icons.check} onPress={() => run(() => answer({ entryId: e.id, confirm: true }), 'Payment confirmed')}>
                  Got it
                </Button>
                <Button size="sm" variant="neutral" onPress={() => run(() => answer({ entryId: e.id, confirm: false }), 'Payment removed')}>
                  Didn’t get it
                </Button>
              </View>
            </View>
          ) : (
            `${when}${e.unconfirmed ? ` · waiting for ${incoming ? 'you' : first} to confirm` : e.note ? ` · ${e.note}` : ''}`
          )
        }
        end={<RowEnd label="payment" amount={money(e.amountCents, e.currency)} />}
        onPress={e.canConfirm ? undefined : () => onPayment(e)}
      />
    )
  }
  const lent = e.effectCents > 0
  return (
    <Row
      leading={<CategoryTile category={e.category} customCategory={e.customCategory} />}
      title={e.description}
      subtitle={`${shortDate(e.date, today)} · ${e.paidBy === 'me' ? 'you' : first} paid ${money(e.amountCents, e.currency)} · ${e.split === 'equal' ? 'split' : e.split === 'full' ? 'owed in full' : 'exact'}`}
      end={
        <RowEnd label={lent ? 'you lent' : 'you borrowed'} amount={money(e.effectCents, e.currency)} color={lent ? colors.owed : colors.owe} />
      }
      pending={isPending(e.id)}
      onPress={() => openExpense(router, { source: 'friend', id: e.id, parentId: friend.id, date: e.date })}
    />
  )
}

function FriendMenu({
  open,
  onClose,
  friend,
  onUpi,
}: {
  open: boolean
  onClose: () => void
  onUpi: () => void
  friend: { id: Id<'friends'>; name: string; email: string | null; status: string | null; upiId: string | null; ownUpiId: string | null }
}) {
  const colors = useColors()
  const router = useRouter()
  const remove = useMutation(api.friends.remove)
  const requestLink = useMutation(api.friends.requestLink)
  const { run } = useRun()

  async function del() {
    onClose()
    const ok = await confirm({
      title: `Remove ${friend.name}?`,
      body: 'Your ledger with them is deleted too. Shared groups aren’t affected. This can’t be undone.',
      confirm: 'Remove',
      destructive: true,
    })
    if (!ok) return
    const done = await run(() => remove({ friendId: friend.id }))
    if (done !== undefined) {
      toast(`Removed ${friend.name}`)
      router.back()
    }
  }

  return (
    <Sheet open={open} onClose={onClose} label="Friend options">
      <SheetTitle kicker={friend.email ?? 'No email'}>{friend.name}</SheetTitle>
      <View style={{ paddingVertical: 8 }}>
        {friend.email && friend.status !== 'linked' && friend.status !== 'pending' ? (
          <Row
            minHeight={56}
            leading={<Tile size={40} radius={13} icon={Icons.verified} iconSize={18} />}
            title="Send a friend request"
            subtitle="Share this ledger with them"
            titleSize={15}
            onPress={() => {
              onClose()
              run(() => requestLink({ friendId: friend.id }), 'Request sent')
            }}
          />
        ) : null}
        {/* Their own, set in their profile, wins over one typed here. */}
        {friend.upiId === friend.ownUpiId ? (
          <Row
            minHeight={56}
            leading={<Tile size={40} radius={13} icon={Icons.phone} iconSize={18} />}
            title={friend.ownUpiId ? 'Change their UPI ID' : 'Add their UPI ID'}
            subtitle={friend.ownUpiId ?? 'To pay them from Settle up'}
            titleSize={15}
            onPress={onUpi}
          />
        ) : null}
        <Row
          minHeight={56}
          leading={<Tile size={40} radius={13} bg={colors.oweSoft} fg={colors.owe} icon={Icons.trash} iconSize={18} />}
          title="Remove friend"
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
  grow: { flex: 1, minWidth: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  gutter: { marginHorizontal: 16 },
  center: { alignItems: 'center', paddingHorizontal: 20 },
  balance: { marginTop: 20, marginHorizontal: 16, padding: 18 },
  buttons: { flexDirection: 'row', gap: 8, marginTop: 14 },
  across: { marginTop: 12, marginHorizontal: 16, paddingBottom: 6 },
  acrossHead: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 16 },
})
