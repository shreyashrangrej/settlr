import { api } from '@settlr/backend/convex/_generated/api'
import type { FunctionReturnType } from 'convex/server'
import { highlightParts } from '@settlr/shared/search'
import type { Currency } from '@settlr/shared/schemas'
import { useQuery } from 'convex/react'
import { useRouter, type Href } from 'expo-router'
import { useEffect, useRef, useState, type ComponentRef } from 'react'
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native'

import { IconButton } from '@/components/button'
import { Chip, ChipRow } from '@/components/controls'
import { Icons, type IconComponent } from '@/components/icons'
import { FriendBalanceEnd, openExpense } from '@/components/ledger'
import { pressedStyle, ripple } from '@/components/ripple'
import { Screen } from '@/components/screen'
import { Card, DayHeading, Empty, Row, RowEnd, Rows, Section, SkeletonRows } from '@/components/surfaces'
import { Sub, Text } from '@/components/text'
import { Avatar, CategoryTile, GroupTile, Tile } from '@/components/tiles'
import { localIsoDate, money, monthName, shortDate } from '@/lib/format'
import { setPrefs, usePrefs } from '@/lib/prefs'
import { addRecentSearch, byMonth } from '@/lib/search'
import { cardShadow, fonts, useColors, useIsDark } from '@/theme'

// Universal search (the web's Ctrl/⌘ K palette): friends, groups and
// expenses from everywhere (`api.search.everything`), opened from the
// search button on each tab. Before you type: recent searches and quick
// actions. Anything else can go to the assistant.

type Results = FunctionReturnType<typeof api.search.everything>
type Tab = 'all' | 'expenses' | 'groups' | 'people'

const DEBOUNCE_MS = 150

export default function SearchScreen() {
  const colors = useColors()
  const router = useRouter()
  const prefs = usePrefs()
  const today = localIsoDate()
  const [text, setText] = useState('')
  const [tab, setTab] = useState<Tab>('all')
  const [focused, setFocused] = useState(true)
  const input = useRef<ComponentRef<typeof TextInput>>(null)

  const q = text.trim()
  const debounced = useDebounced(q, DEBOUNCE_MS)
  const data = useQuery(
    api.search.everything,
    debounced ? { q: debounced, limit: tab === 'expenses' ? 30 : 12 } : 'skip',
  )
  // While typing, the last results stay up until the new ones arrive.
  const last = useRef<Results | undefined>(undefined)
  if (data) last.current = data
  const results = q ? (data ?? last.current) : undefined
  const searching = Boolean(q) && (debounced !== q || data === undefined)

  function remember() {
    if (q) setPrefs({ recentSearches: addRecentSearch(prefs.recentSearches, q) })
  }
  function open(href: Href) {
    remember()
    router.push(href)
  }

  const hq = results?.q ?? q
  const people = results?.friends ?? []
  const groups = results?.groups ?? []
  const expenses = results?.expenses ?? []
  const nothing = results && people.length + groups.length + expenses.length === 0

  return (
    <Screen>
      <View style={styles.head}>
        <IconButton
          icon={Icons.back}
          label="Back"
          color={colors.text}
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
        />
        <View
          style={[
            styles.field,
            { backgroundColor: colors.surface, borderColor: focused ? colors.accent : colors.line },
          ]}
        >
          <Icons.search color={colors.faint} size={18} />
          <TextInput
            ref={input}
            autoFocus
            value={text}
            onChangeText={setText}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onSubmitEditing={remember}
            accessibilityLabel="Search"
            placeholder="Expenses, people, groups"
            placeholderTextColor={colors.faint}
            selectionColor={colors.accent}
            cursorColor={colors.accent}
            returnKeyType="search"
            autoCorrect={false}
            autoCapitalize="none"
            style={[styles.input, { color: colors.text, fontFamily: fonts.sans[700] }]}
          />
          {text ? (
            <IconButton
              icon={Icons.x}
              label="Clear search"
              tone="neutral"
              size={34}
              iconSize={16}
              onPress={() => {
                setText('')
                input.current?.focus()
              }}
            />
          ) : null}
        </View>
      </View>

      {!q ? (
        <Start
          recent={prefs.recentSearches}
          onRecent={setText}
          onForget={(r) => setPrefs({ recentSearches: prefs.recentSearches.filter((x) => x !== r) })}
          onClear={() => setPrefs({ recentSearches: [] })}
          go={(href) => router.push(href)}
        />
      ) : (
        <>
          <ChipRow style={styles.chips}>
            {(
              [
                ['all', 'All', null],
                ['expenses', 'Expenses', expenses.length + (results?.moreExpenses ? '+' : '')],
                ['groups', 'Groups', groups.length],
                ['people', 'People', people.length],
              ] as const
            ).map(([value, label, count]) => (
              <Chip
                key={value}
                tone={tab === value ? 'on' : 'neutral'}
                selected={tab === value}
                onPress={() => setTab(value)}
              >
                {results && count !== null ? `${label} · ${count}` : label}
              </Chip>
            ))}
          </ChipRow>

          {!results ? (
            <View style={styles.gutter}>
              <SkeletonRows count={3} />
            </View>
          ) : nothing && !searching ? (
            <Empty
              icon={Icons.search}
              title={`Nothing matches “${q}”`}
              hint="Try fewer letters, or ask the assistant."
            />
          ) : (
            <>
              {tab === 'all' && people.length + groups.length > 0 ? (
                <>
                  <Section title="People & groups" />
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                    style={{ flexGrow: 0 }}
                    contentContainerStyle={styles.strip}
                  >
                    {people.map((f) => (
                      <Tilecard
                        key={f.id}
                        label={`${f.name}, friend`}
                        art={<Avatar name={f.name} id={f.id} size="md" />}
                        name={<Marked text={f.name} q={hq} weight={700} size={13} align="center" lines={2} />}
                        balance={firstBalance(f.balances)}
                        onPress={() => open(`/friends/${f.id}`)}
                      />
                    ))}
                    {groups.map((g) => (
                      <Tilecard
                        key={g.id}
                        label={`${g.name}, group`}
                        art={<GroupTile id={g.id} name={g.name} size={44} radius={14} />}
                        name={<Marked text={g.name} q={hq} weight={700} size={13} align="center" lines={2} />}
                        balance={g.myNetCents ? [g.currency, g.myNetCents] : null}
                        onPress={() => open(`/groups/${g.id}`)}
                      />
                    ))}
                  </ScrollView>
                </>
              ) : null}

              {tab === 'people' && people.length > 0 ? (
                <View style={[styles.gutter, styles.block]}>
                  <Card>
                    <Rows>
                      {people.map((f) => (
                        <Row
                          key={f.id}
                          leading={<Avatar name={f.name} id={f.id} />}
                          title={<Marked text={f.name} q={hq} />}
                          subtitle={f.email ?? 'Friend'}
                          end={<FriendBalanceEnd balances={f.balances} />}
                          onPress={() => open(`/friends/${f.id}`)}
                        />
                      ))}
                    </Rows>
                  </Card>
                </View>
              ) : null}

              {tab === 'groups' && groups.length > 0 ? (
                <View style={[styles.gutter, styles.block]}>
                  <Card>
                    <Rows>
                      {groups.map((g) => (
                        <Row
                          key={g.id}
                          leading={<GroupTile id={g.id} name={g.name} />}
                          title={<Marked text={g.name} q={hq} />}
                          subtitle={
                            g.matchedMember ? (
                              <Marked text={`With ${g.matchedMember}`} q={hq} weight={500} size={13} color="muted" />
                            ) : (
                              `${g.memberCount} people${g.archived ? ' · archived' : ''}`
                            )
                          }
                          end={
                            g.myNetCents ? (
                              <RowEnd
                                label={g.myNetCents > 0 ? 'you’re owed' : 'you owe'}
                                amount={money(Math.abs(g.myNetCents), g.currency)}
                                color={g.myNetCents > 0 ? colors.owed : colors.owe}
                              />
                            ) : (
                              <Sub>settled</Sub>
                            )
                          }
                          onPress={() => open(`/groups/${g.id}`)}
                        />
                      ))}
                    </Rows>
                  </Card>
                </View>
              ) : null}

              {(tab === 'all' || tab === 'expenses') && expenses.length > 0
                ? byMonth(expenses).map((run) => (
                    <View key={run.month}>
                      <DayHeading>{monthName(run.month, today)}</DayHeading>
                      <View style={styles.gutter}>
                        <Card>
                          <Rows>
                            {run.items.map((e) => (
                              <Row
                                key={e.key}
                                leading={<CategoryTile category={e.category} customCategory={e.customCategory} />}
                                title={<Marked text={e.description} q={hq} />}
                                subtitle={[
                                  e.where?.name ?? 'Personal',
                                  shortDate(e.date, today),
                                  e.source === 'personal' ? null : e.paidBy === 'You' ? 'you paid' : `${e.paidBy} paid`,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                                end={
                                  <RowEnd
                                    amount={money(e.shareCents, e.currency)}
                                    sub={
                                      e.shareCents === e.amountCents
                                        ? undefined
                                        : `of ${money(e.amountCents, e.currency)}`
                                    }
                                  />
                                }
                                onPress={() => {
                                  remember()
                                  openExpense(router, {
                                    source: e.source,
                                    id: e.id,
                                    parentId: e.where?.id,
                                    date: e.date,
                                  })
                                }}
                              />
                            ))}
                          </Rows>
                        </Card>
                      </View>
                    </View>
                  ))
                : null}

              {tab === 'all' && results.moreExpenses ? (
                <Pressable accessibilityRole="button" onPress={() => setTab('expenses')} style={styles.more} hitSlop={8}>
                  <Text weight={700} size={14} color="accentInk">
                    See all expenses
                  </Text>
                </Pressable>
              ) : null}
            </>
          )}

          {tab === 'all' ? (
            <AskCard
              q={q}
              onPress={() => open({ pathname: '/assistant', params: { prompt: q } })}
            />
          ) : null}
        </>
      )}
    </Screen>
  )
}

/** Before you type: recent searches and the quick actions. */
function Start({
  recent,
  onRecent,
  onForget,
  onClear,
  go,
}: {
  recent: Array<string>
  onRecent: (text: string) => void
  onForget: (text: string) => void
  onClear: () => void
  go: (href: Href) => void
}) {
  const colors = useColors()
  const actions: Array<{ label: string; icon: IconComponent; href: Href }> = [
    { label: 'Add expense', icon: Icons.plus, href: '/add' },
    { label: 'New group', icon: Icons.users, href: '/groups/new' },
    { label: 'Add a friend', icon: Icons.userPlus, href: '/friends/new' },
    { label: 'Ask AI', icon: Icons.spark, href: '/assistant' },
  ]
  return (
    <>
      {recent.length > 0 ? (
        <>
          <Section title="Recent" action="Clear" onAction={onClear} />
          <View style={styles.gutter}>
            <Card>
              {recent.map((r) => (
                <Row
                  key={r}
                  minHeight={52}
                  accessibilityLabel={`Search for ${r}`}
                  leading={<Icons.clock color={colors.faint} size={18} />}
                  title={r}
                  titleSize={15}
                  end={
                    <IconButton
                      icon={Icons.x}
                      label={`Forget ${r}`}
                      size={34}
                      iconSize={16}
                      color={colors.faint}
                      onPress={() => onForget(r)}
                    />
                  }
                  onPress={() => onRecent(r)}
                />
              ))}
            </Card>
          </View>
        </>
      ) : null}
      <Section title="Quick actions" />
      <View style={styles.actions}>
        {actions.map((a) => (
          <Chip
            key={a.label}
            tone="neutral"
            height={44}
            leading={
              <Tile size={30} radius={15} bg={colors.accentSoft} fg={colors.accentInk} icon={a.icon} iconSize={15} />
            }
            onPress={() => go(a.href)}
          >
            {a.label}
          </Chip>
        ))}
      </View>
    </>
  )
}

/** A friend or group in the "People & groups" strip. */
function Tilecard({
  label,
  art,
  name,
  balance,
  onPress,
}: {
  label: string
  art: React.ReactNode
  name: React.ReactNode
  balance: [Currency, number] | null
  onPress: () => void
}) {
  const colors = useColors()
  const isDark = useIsDark()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      android_ripple={ripple(colors.text)}
      style={({ pressed }) => [
        styles.tilecard,
        { backgroundColor: colors.surface },
        cardShadow(isDark),
        pressedStyle(pressed),
      ]}
    >
      {art}
      {name}
      {balance ? (
        <Text weight={800} size={12} tabular color={balance[1] > 0 ? 'owed' : 'owe'}>
          {`${balance[1] > 0 ? '+' : '−'}${money(Math.abs(balance[1]), balance[0])}`}
        </Text>
      ) : (
        <Text weight={700} size={12} color="faint">
          settled
        </Text>
      )}
    </Pressable>
  )
}

function AskCard({ q, onPress }: { q: string; onPress: () => void }) {
  const colors = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Ask the assistant about “${q}”`}
      onPress={onPress}
      android_ripple={ripple(colors.accentInk)}
      style={({ pressed }) => [styles.ask, { backgroundColor: colors.accentSoft }, pressedStyle(pressed)]}
    >
      <Icons.spark color={colors.accentInk} size={20} />
      <Text weight={700} size={14} color="accentInk" style={styles.grow} numberOfLines={2}>
        {`Ask the assistant: “${q}”`}
      </Text>
      <Icons.arrowR color={colors.accentInk} size={18} />
    </Pressable>
  )
}

/** `text` with the parts the search matched tinted. */
function Marked({
  text,
  q,
  weight = 700,
  size = 15.5,
  color,
  align,
  lines = 1,
}: {
  text: string
  q: string
  weight?: 500 | 600 | 700 | 800
  size?: number
  color?: string
  align?: 'center'
  lines?: number
}) {
  const colors = useColors()
  return (
    <Text weight={weight} size={size} color={color} align={align} numberOfLines={lines}>
      {highlightParts(text, q).map((part, i) =>
        part.match ? (
          <Text
            key={i}
            weight={weight}
            size={size}
            style={{ backgroundColor: colors.accentSoft, color: colors.accentInk }}
          >
            {part.text}
          </Text>
        ) : (
          part.text
        ),
      )}
    </Text>
  )
}

function firstBalance(balances: Record<string, number>): [Currency, number] | null {
  const open = Object.entries(balances).filter(([, c]) => c !== 0)
  if (open.length === 0) return null
  const [currency, cents] = open.sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))[0]!
  return [currency as Currency, cents]
}

function useDebounced(value: string, ms: number) {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    // Clearing the box shouldn't wait.
    if (value === '') {
      setDebounced('')
      return
    }
    const timer = setTimeout(() => setDebounced(value), ms)
    return () => clearTimeout(timer)
  }, [value, ms])
  return debounced
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingLeft: 8, paddingRight: 12, paddingTop: 6 },
  field: {
    flex: 1,
    height: 50,
    borderRadius: 999,
    borderWidth: 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 16,
    paddingRight: 6,
  },
  input: { flex: 1, minWidth: 0, fontSize: 16, paddingVertical: 0, height: '100%' },
  chips: { marginTop: 14 },
  gutter: { paddingHorizontal: 16 },
  block: { marginTop: 16 },
  strip: { gap: 10, paddingHorizontal: 16, paddingBottom: 4 },
  tilecard: {
    width: 92,
    alignItems: 'center',
    gap: 6,
    paddingVertical: 12,
    paddingHorizontal: 6,
    borderRadius: 20,
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingHorizontal: 16 },
  more: { alignSelf: 'center', marginTop: 14 },
  ask: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 16,
    marginTop: 18,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 20,
  },
  grow: { flex: 1 },
})
