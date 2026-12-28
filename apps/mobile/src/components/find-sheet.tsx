import { api } from '@settlr/backend/convex/_generated/api'
import { CATEGORIES } from '@settlr/shared/schemas'
import { useQuery } from 'convex/react'
import { useEffect, useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'

import { Button, IconButton } from '@/components/button'
import { Chip, ChipRow, Field, Segmented } from '@/components/controls'
import { categoryIcon, Icons } from '@/components/icons'
import { Sheet, SheetTitle } from '@/components/overlay'
import { Text } from '@/components/text'
import { Avatar } from '@/components/tiles'
import { categoryLook } from '@/lib/category'
import { findKey, NO_FIND, showLabel, SORTS, SOURCES, type Find, type Sort, type Source } from '@/lib/find'
import { firstName } from '@/lib/format'

/**
 * "Find and sort", the same everywhere there's a list of expenses: words, a
 * category, who paid (when `people` are given) and the order. The list
 * behind it changes as you pick.
 */
export function FindSheet({
  open,
  onClose,
  where,
  value,
  onChange,
  people,
  source,
  onSource,
  count,
  hasMore = false,
}: {
  open: boolean
  onClose: () => void
  /** "Search in Goa Trip". */
  where: string
  value: Find
  onChange: (value: Find) => void
  people?: Array<{ id: string; name: string; me: boolean }>
  /** On a list of every kind: only groups, friends or personal. */
  source?: Source
  onSource?: (source: Source) => void
  /** How many the list has now; undefined while it loads. */
  count: number | undefined
  hasMore?: boolean
}) {
  const own = useQuery(api.categories.list, open ? {} : 'skip')
  const [text, setText] = useState(value.q)
  useEffect(() => {
    if (open) setText(value.q)
    // Starts from what's there each time it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])
  // Searches once you pause, not on every letter.
  useEffect(() => {
    if (!open || text === value.q) return
    const timer = setTimeout(() => onChange({ ...value, q: text }), 250)
    return () => clearTimeout(timer)
  }, [onChange, open, text, value])

  const categories = [
    ...CATEGORIES.map((c) => ({ key: c as string, category: c as string, customCategory: null })),
    ...(own ?? []).map((c) => ({ key: c.id as string, category: 'other', customCategory: c })),
  ]
  const searching = text !== value.q
  return (
    <Sheet open={open} onClose={onClose} label="Find and sort">
      <SheetTitle>Find and sort</SheetTitle>
      <ScrollView style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled">
        <View style={styles.search}>
          <Field
            accessibilityLabel={`Search in ${where}`}
            icon={Icons.search}
            value={text}
            onChangeText={setText}
            placeholder={`Search in ${where}`}
            returnKeyType="search"
            onSubmitEditing={onClose}
            maxLength={100}
            right={text ? <IconButton icon={Icons.x} label="Clear search" size={36} iconSize={16} onPress={() => setText('')} /> : null}
          />
        </View>
        {source && onSource ? (
          <>
            <Heading>Where it was</Heading>
            <ChipRow>
              {(Object.keys(SOURCES) as Array<Source>).map((s) => (
                <Chip key={s} tone={source === s ? 'on' : 'neutral'} selected={source === s} onPress={() => onSource(s)}>
                  {SOURCES[s]}
                </Chip>
              ))}
            </ChipRow>
          </>
        ) : null}
        <Heading>Category</Heading>
        <ChipRow>
          <Chip tone={value.category === 'all' ? 'on' : 'neutral'} selected={value.category === 'all'} onPress={() => onChange({ ...value, category: 'all' })}>
            All
          </Chip>
          {categories.map((c) => {
            const look = categoryLook(c)
            const on = value.category === c.key
            return (
              <Chip key={c.key} icon={categoryIcon(look.icon)} tone={on ? 'on' : 'neutral'} selected={on} onPress={() => onChange({ ...value, category: on ? 'all' : c.key })}>
                {look.name}
              </Chip>
            )
          })}
        </ChipRow>
        {people ? (
          <>
            <Heading>Paid by</Heading>
            <ChipRow>
              <Chip tone={value.paidBy === '' ? 'on' : 'neutral'} selected={value.paidBy === ''} onPress={() => onChange({ ...value, paidBy: '' })}>
                Anyone
              </Chip>
              {people.map((p) => {
                const on = value.paidBy === p.id
                return (
                  <Chip
                    key={p.id}
                    tone={on ? 'on' : 'neutral'}
                    selected={on}
                    accessibilityLabel={`Paid by ${p.me ? 'you' : p.name}`}
                    leading={<Avatar id={p.id} name={p.name} me={p.me} size="xs" />}
                    onPress={() => onChange({ ...value, paidBy: on ? '' : p.id })}
                  >
                    {p.me ? 'You' : firstName(p.name)}
                  </Chip>
                )
              })}
            </ChipRow>
          </>
        ) : null}
        <Heading>Sort by</Heading>
        <View style={{ paddingHorizontal: 16 }}>
          <Segmented
            label="Sort by"
            value={value.sort}
            onChange={(sort) => onChange({ ...value, sort })}
            options={(Object.keys(SORTS) as Array<Sort>).map((s) => ({ value: s, label: SORTS[s] }))}
          />
        </View>
      </ScrollView>
      <View style={styles.actions}>
        <Button
          variant="neutral"
          onPress={() => {
            setText('')
            onChange(NO_FIND)
            onSource?.('all')
          }}
        >
          Clear
        </Button>
        <Button style={styles.flex} onPress={onClose}>
          {showLabel(searching ? undefined : count, hasMore)}
        </Button>
      </View>
    </Sheet>
  )
}

/** Above a list that's filtered or sorted: what by, each with its own way back. */
export function FindChips({
  value,
  onChange,
  people,
  source = 'all',
  onSource,
}: {
  value: Find
  onChange: (value: Find) => void
  people?: Array<{ id: string; name: string; me: boolean }>
  source?: Source
  onSource?: (source: Source) => void
}) {
  const own = useQuery(api.categories.list, value.category === 'all' ? 'skip' : {})
  if (findKey(value) === findKey(NO_FIND) && source === 'all') return null
  const custom = own?.find((c) => c.id === value.category)
  const payer = people?.find((p) => p.id === value.paidBy)
  const chips: Array<{ text: string; without: Partial<Find> }> = [
    ...(value.q.trim() ? [{ text: `“${value.q.trim()}”`, without: { q: '' } }] : []),
    ...(value.category !== 'all' ? [{ text: categoryLook({ category: value.category, customCategory: custom }).name, without: { category: 'all' } }] : []),
    ...(value.paidBy ? [{ text: `Paid by ${payer?.me ? 'you' : firstName(payer?.name ?? 'someone')}`, without: { paidBy: '' } }] : []),
    ...(value.sort !== 'newest' ? [{ text: `${SORTS[value.sort]} first`, without: { sort: 'newest' as const } }] : []),
  ]
  return (
    <ChipRow style={{ marginTop: 14 }}>
      {source !== 'all' ? (
        <Chip tone="accent" iconRight={Icons.x} accessibilityLabel={`Remove filter: ${SOURCES[source]}`} onPress={() => onSource?.('all')}>
          {SOURCES[source]}
        </Chip>
      ) : null}
      {chips.map((c) => (
        <Chip key={c.text} tone="accent" iconRight={Icons.x} accessibilityLabel={`Remove filter: ${c.text}`} onPress={() => onChange({ ...value, ...c.without })}>
          {c.text}
        </Chip>
      ))}
    </ChipRow>
  )
}

function Heading({ children }: { children: string }) {
  return (
    <Text weight={700} size={13} color="muted" style={styles.heading}>
      {children}
    </Text>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  search: { paddingHorizontal: 16, paddingTop: 16 },
  heading: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 10 },
  actions: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingTop: 22 },
})
