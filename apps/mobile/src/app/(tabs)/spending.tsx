import { api } from '@settlr/backend/convex/_generated/api'
import type { Currency } from '@settlr/shared/schemas'
import { useQuery } from 'convex/react'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { Button, IconButton } from '@/components/button'
import { Chip, ChipRow, Segmented } from '@/components/controls'
import { FindChips, FindSheet } from '@/components/find-sheet'
import { Icons, type IconComponent } from '@/components/icons'
import { MonthItemRow } from '@/components/ledger'
import { ListScreen } from '@/components/list-screen'
import { MonthNav } from '@/components/month-nav'
import { Ring } from '@/components/ring'
import { TabHeader } from '@/components/screen'
import { Bar, Card, Empty, Rise, Row, Section, SkeletonRows } from '@/components/surfaces'
import { Label, Sub, Text } from '@/components/text'
import { CategoryTile, Tile } from '@/components/tiles'
import { allBalances } from '@/lib/banks'
import { categoryLook } from '@/lib/category'
import { totalsText } from '@/lib/family'
import { findArgs, findKey, isFiltered, NO_FIND, type Find, type Source } from '@/lib/find'
import { localIsoDate, money, monthName, shortDate } from '@/lib/format'
import { useKept } from '@/lib/list'
import { usePrefs } from '@/lib/prefs'
import { dueSoon } from '@/lib/repeat'
import { useColors, type Hue } from '@/theme'

const PAGE = 30

export default function SpendingScreen() {
  const colors = useColors()
  const router = useRouter()
  const prefs = usePrefs()
  const today = localIsoDate()
  const thisMonth = today.slice(0, 7)
  const [month, setMonth] = useState(thisMonth)
  const [source, setSource] = useState<Source>('all')
  const [find, setFind] = useState<Find>(NO_FIND)
  const [finding, setFinding] = useState(false)
  const [tag, setTag] = useState<string | null>(null)
  const [limit, setLimit] = useState(PAGE)
  const [picked, setPicked] = useState<Currency | null>(null)

  const budgets = useQuery(api.budgets.list)
  const family = useQuery(api.family.overview, { month })
  const bills = useQuery(api.creditCards.nextBills, { today })
  const banks = useQuery(api.banks.mine)
  const repeating = useQuery(api.recurring.list)
  const inbox = useQuery(api.inbox.list)
  const { paidBy: _, ...args } = findArgs(find)
  const loaded = useQuery(api.expenses.month, {
    month,
    ...args,
    source,
    limit,
    ...(tag ? { tag } : {}),
  })
  const list = useKept(loaded, `${month} ${source} ${tag ?? ''}`)
  // The whole month's totals (not just the filtered list) come with it.
  const spending = list?.spending

  const currencies = (spending ?? []).map((s) => s.currency)
  const budgetCurrency = budgets?.find((b) => currencies.includes(b.currency))?.currency ?? budgets?.[0]?.currency
  const currency: Currency = picked && currencies.includes(picked) ? picked : (budgetCurrency ?? currencies[0] ?? prefs.currency)
  const row = spending?.find((s) => s.currency === currency)
  const budget = budgets?.find((b) => b.currency === currency)
  const total = row ? { all: row.total, personal: row.personal, group: row.groups, friend: row.friends }[source] : 0
  const daysInMonth = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate()
  const daysLeft = month === thisMonth ? daysInMonth - Number(today.slice(8, 10)) + 1 : 0
  const left = budget ? budget.amountCents - (row?.total ?? 0) : 0

  // By category: the month's share in this currency (personal only when filtered).
  // Keyed by `categoryKey`: a built-in category, or a custom one's id with
  // its look in `customCategories` (an older backend sends neither).
  const categories = (
    source === 'personal'
      ? (list?.byCategory ?? [])
          .filter((c) => c.currency === currency)
          .map((c) => ({ key: c.key ?? c.category, category: c.category, customCategory: c.customCategory ?? null, cents: c.cents }))
      : Object.entries(row?.byCategory ?? {}).map(([key, cents]) => {
          const customCategory = row?.customCategories?.[key] ?? null
          return { key, category: customCategory ? 'other' : key, customCategory, cents }
        })
  )
    .filter((c) => c.cents > 0)
    .sort((a, b) => b.cents - a.cents)
  const biggest = categories[0]?.cents ?? 1

  function go(next: string) {
    setMonth(next)
    setLimit(PAGE)
    setTag(null)
  }
  function changeFind(next: Find) {
    setFind(next)
    if (findKey(next) !== findKey(find)) setLimit(PAGE)
  }
  function changeSource(next: Source) {
    setSource(next)
    setLimit(PAGE)
  }
  const soon = dueSoon(repeating ?? [], today)

  const header = (
    <>
      <TabHeader
        title="Spending"
        actions={<IconButton icon={Icons.search} tone="filled" label="Search" onPress={() => router.push('/search')} />}
      />
      <Rise index={1} style={styles.controls}>
        <MonthNav month={month} today={today} onChange={go} />
        <Segmented
          style={styles.grow}
          value={source}
          onChange={changeSource}
          options={[
            { value: 'all', label: 'Everything' },
            { value: 'personal', label: 'Personal' },
          ]}
          label="What to show"
        />
      </Rise>

      {currencies.length > 1 ? (
        <ChipRow style={{ marginTop: 12 }}>
          {currencies.map((c) => (
            <Chip key={c} tone={c === currency ? 'on' : 'neutral'} selected={c === currency} onPress={() => setPicked(c)}>
              {c}
            </Chip>
          ))}
        </ChipRow>
      ) : null}

      <Rise index={2}>
        <Card onPress={() => router.push({ pathname: '/budget', params: { currency, month } })} accessibilityLabel="Budget" style={styles.budget}>
          {budget ? (
            <Ring
              value={(row?.total ?? 0) / budget.amountCents}
              color={left < 0 ? colors.owe : colors.accent}
              label={`${Math.round(((row?.total ?? 0) / budget.amountCents) * 100)}% of budget used`}
            >
              <Text display weight={800} size={24} lineHeight={28} tabular>
                {Math.round(((row?.total ?? 0) / budget.amountCents) * 100)}%
              </Text>
              <Label style={{ fontSize: 11 }}>of budget</Label>
            </Ring>
          ) : (
            <Ring value={0}>
              <Icons.piggy color={colors.muted} size={30} />
            </Ring>
          )}
          <View style={styles.grow}>
            <Label>{`${{ all: 'Your share', personal: 'Personal', group: 'Your share in groups', friend: 'Your share with friends' }[source]} ${month === thisMonth ? 'this month' : 'that month'}`}</Label>
            <Text display weight={800} size={32} lineHeight={38} tracking={-0.035} tabular adjustsFontSizeToFit numberOfLines={1}>
              {money(total, currency)}
            </Text>
            {budget ? (
              <>
                <Sub style={{ marginTop: 4 }}>
                  <Text weight={800} size={13} tabular color={left < 0 ? colors.owe : colors.owed}>
                    {left < 0 ? `${money(-left, currency)} over` : `${money(left, currency)} left`}
                  </Text>{' '}
                  of {money(budget.amountCents, currency)}
                </Sub>
                {daysLeft > 0 && left > 0 ? (
                  <Sub>
                    {money(Math.floor(left / daysLeft), currency)} a day for {daysLeft} {daysLeft === 1 ? 'day' : 'days'}
                  </Sub>
                ) : null}
              </>
            ) : (
              <Text weight={700} size={13.5} color="accentInk" style={{ marginTop: 4 }}>
                Set a monthly budget
              </Text>
            )}
          </View>
        </Card>
      </Rise>

      <Rise index={3} style={styles.tiles}>
        <View style={styles.tileRow}>
          <GoTile
            icon={Icons.repeat}
            hue="violet"
            title="Recurring"
            sub={soon.first ? `${soon.count} soon · next ${shortDate(soon.first.nextDate, today)}` : repeating?.length ? 'Nothing due soon' : 'Bills that add themselves'}
            onPress={() => router.push('/recurring')}
          />
          <GoTile icon={Icons.chart} hue="teal" title="Recap" sub={`${monthName(month, today)} in review`} onPress={() => router.push({ pathname: '/recap', params: { month } })} />
        </View>
        <View style={styles.tileRow}>
          <GoTile icon={Icons.mail} hue="blue" title="Receipt inbox" sub={inbox?.length ? `${inbox.length} to check` : 'Forward a receipt'} onPress={() => router.push('/inbox')} />
          <GoTile icon={Icons.trash} hue="gray" title="Trash" sub="Kept for 30 days" onPress={() => router.push('/trash')} />
        </View>
      </Rise>

      {family ? (
        <Rise index={3}>
          <Card onPress={() => router.push('/family')} accessibilityLabel="Family" style={styles.family}>
            <Tile hue="rose" size={40} radius={13} icon={Icons.family} iconSize={18} />
            <View style={styles.grow}>
              <Text weight={700} size={15}>
                Family
              </Text>
              <Sub numberOfLines={1}>
                {family.members.length === 0
                  ? 'Track what you spend on the people you look after'
                  : family.count === 0
                    ? `Nothing on ${family.members.length === 1 ? family.members[0]?.name : `your ${family.members.length} family members`} this month`
                    : `${totalsText(family.totals)} on ${family.members.length === 1 ? family.members[0]?.name : `${family.members.length} people`}`}
              </Sub>
            </View>
            <Icons.chevR color={colors.faint} size={18} />
          </Card>
        </Rise>
      ) : null}

      {bills ? (
        <Rise index={3}>
          <Card onPress={() => router.push('/cards')} accessibilityLabel="Credit cards" style={styles.family}>
            <Tile hue="violet" size={40} radius={13} icon={Icons.card} iconSize={18} />
            <View style={styles.grow}>
              <Text weight={700} size={15}>
                Credit cards
              </Text>
              <Sub numberOfLines={1}>
                {bills.cards === 0
                  ? 'See what your next card bill will be'
                  : bills.totals.length === 0
                    ? `Nothing on your next ${bills.cards === 1 ? 'bill' : 'bills'} yet`
                    : `${totalsText(bills.totals)} on your next ${bills.cards === 1 ? 'bill' : 'bills'}`}
              </Sub>
            </View>
            <Icons.chevR color={colors.faint} size={18} />
          </Card>
        </Rise>
      ) : null}

      {banks ? (
        <Rise index={3}>
          <Card onPress={() => router.push('/banks')} accessibilityLabel="Bank accounts" style={styles.family}>
            <Tile hue="blue" size={40} radius={13} icon={Icons.bank} iconSize={18} />
            <View style={styles.grow}>
              <Text weight={700} size={15}>
                Bank accounts
              </Text>
              <Sub numberOfLines={1}>
                {banks.length === 0
                  ? 'Keep your balances up to date as you pay by UPI'
                  : `${allBalances(banks)} in ${banks.length === 1 ? banks[0]?.name : `${banks.length} accounts`}`}
              </Sub>
            </View>
            <Icons.chevR color={colors.faint} size={18} />
          </Card>
        </Rise>
      ) : null}

      {source === 'all' && row && row.total > 0 ? (
        <Rise index={3}>
          <Card style={styles.where}>
            <Text weight={800} size={15}>
              Where it went
            </Text>
            <View style={styles.stacked}>
              {[
                [row.groups, colors.accent],
                [row.friends, colors.hues.blue.fg],
                [row.personal, colors.hues.amber.fg],
              ]
                .filter(([v]) => (v as number) > 0)
                .map(([v, c], i) => (
                  <View key={i} style={{ flex: v as number, height: 12, borderRadius: 6, backgroundColor: c as string }} />
                ))}
            </View>
            <View style={styles.legend}>
              {(
                [
                  ['Groups', row.groups, colors.accent],
                  ['Friends', row.friends, colors.hues.blue.fg],
                  ['Personal', row.personal, colors.hues.amber.fg],
                ] as const
              ).map(([label, v, c]) => (
                <View key={label} style={styles.grow}>
                  <View style={styles.legendHead}>
                    <View style={[styles.swatch, { backgroundColor: c }]} />
                    <Label>{label}</Label>
                  </View>
                  <Text weight={800} size={15} tabular>
                    {money(v, currency)}
                  </Text>
                </View>
              ))}
            </View>
          </Card>
        </Rise>
      ) : null}

      {categories.length > 0 ? (
        <>
          <Section title="By category" right={<Label>{source === 'personal' ? 'personal' : 'your share'}</Label>} />
          <Rise index={4}>
            <Card style={[styles.gutter, { paddingVertical: 6 }]}>
              {categories.map(({ key, cents, ...category }) => (
                <Row
                  key={key}
                  minHeight={58}
                  style={{ paddingVertical: 8 }}
                  leading={<CategoryTile {...category} size={38} />}
                  title={
                    <View>
                      <View style={styles.catHead}>
                        <Text weight={700} size={14.5}>
                          {categoryLook(category).name}
                        </Text>
                        <Text weight={700} size={14.5} tabular>
                          {money(cents, currency)}
                        </Text>
                      </View>
                      <View style={{ marginTop: 6 }}>
                        <Bar value={cents / biggest} color={colors.hues[categoryLook(category).hue].fg} height={6} />
                      </View>
                    </View>
                  }
                />
              ))}
            </Card>
          </Rise>
        </>
      ) : null}

      <Section
        title={month === thisMonth ? 'This month' : monthName(month, today)}
        right={
          <View style={styles.listHead}>
            {list ? <Label>{list.matchCount === 1 ? '1 expense' : `${list.matchCount} expenses`}</Label> : null}
            <Chip height={34} icon={Icons.sliders} onPress={() => setFinding(true)}>
              Filter
            </Chip>
          </View>
        }
      />
      {/* Everything and Personal have their own switch above. */}
      <FindChips value={find} onChange={changeFind} source={source === 'personal' ? 'all' : source} onSource={changeSource} />
      {list && list.tags.length > 0 ? (
        <ChipRow style={{ marginTop: 10, marginBottom: 10 }}>
          <Chip tone={tag === null ? 'on' : 'neutral'} selected={tag === null} onPress={() => setTag(null)}>
            Any tag
          </Chip>
          {list.tags.map((t) => (
            <Chip key={t} icon={Icons.hash} tone={tag === t ? 'on' : 'neutral'} selected={tag === t} onPress={() => setTag(tag === t ? null : t)}>
              {t}
            </Chip>
          ))}
        </ChipRow>
      ) : null}
      {list === undefined ? (
        <Rise index={5} style={styles.gutter}>
          <SkeletonRows count={4} />
        </Rise>
      ) : list.items.length === 0 ? (
        <Rise index={5} style={styles.gutter}>
          <Card>
            {isFiltered(find) || tag || source === 'group' || source === 'friend' ? (
              <Empty icon={Icons.search} title="Nothing matches" hint="Try other words, or take a filter off." />
            ) : <Empty
              title={source === 'personal' ? 'No personal spending' : 'Nothing spent'}
              hint={month === thisMonth ? 'Add what you spend and it shows up here.' : 'Nothing was added in this month.'}
              action={month === thisMonth ? 'Add expense' : undefined}
              onAction={() => router.push({ pathname: '/add', params: source === 'personal' ? { kind: 'personal' } : {} })}
            />}
          </Card>
        </Rise>
      ) : null}
    </>
  )

  return (
    <View style={{ flex: 1 }}>
    <ListScreen
      tab
      header={header}
      sections={[{ key: month, items: list?.items ?? [] }]}
      keyOf={(item) => item.key}
      renderRow={(item) => <MonthItemRow item={item} today={today} mode="share" />}
      riseIndex={5}
      footer={
        list?.hasMore ? (
          <Button
            variant="neutral"
            size="md"
            style={[styles.gutter, { marginTop: 12 }]}
            loading={loaded === undefined}
            onPress={() => setLimit((l) => l + PAGE)}
          >
            Show more
          </Button>
        ) : undefined
      }
    />
      <FindSheet
        open={finding}
        onClose={() => setFinding(false)}
        where={monthName(month, today)}
        value={find}
        onChange={changeFind}
        source={source}
        onSource={changeSource}
        count={loaded?.matchCount}
      />
    </View>
  )
}

/** A way on from Spending: Recurring, Recap, Receipt inbox, Trash. */
function GoTile({ icon, hue, title, sub, onPress }: { icon: IconComponent; hue: Hue; title: string; sub: string; onPress: () => void }) {
  return (
    <Card onPress={onPress} accessibilityLabel={title} style={styles.tile}>
      <Tile hue={hue} size={38} radius={13} icon={icon} iconSize={18} />
      <View>
        <Text weight={700} size={15} numberOfLines={1}>
          {title}
        </Text>
        <Sub numberOfLines={1}>{sub}</Sub>
      </View>
    </Card>
  )
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  gutter: { marginHorizontal: 16 },
  controls: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingTop: 4 },
  tiles: { marginTop: 12, marginHorizontal: 16, gap: 10 },
  tileRow: { flexDirection: 'row', gap: 10 },
  tile: { flex: 1, minWidth: 0, padding: 14, gap: 10 },
  listHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  budget: { marginTop: 14, marginHorizontal: 16, padding: 18, flexDirection: 'row', alignItems: 'center', gap: 18 },
  family: { marginTop: 12, marginHorizontal: 16, paddingVertical: 14, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12 },
  where: { marginTop: 12, marginHorizontal: 16, paddingVertical: 16, paddingHorizontal: 18 },
  stacked: { flexDirection: 'row', gap: 3, marginTop: 12 },
  legend: { flexDirection: 'row', gap: 8, marginTop: 12 },
  legendHead: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  swatch: { width: 8, height: 8, borderRadius: 2 },
  catHead: { flexDirection: 'row', justifyContent: 'space-between' },
})
