'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { convexQuery } from '@convex-dev/react-query'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import {
  ArrowRight,
  CornerDownLeft,
  HandCoins,
  History,
  LoaderCircle,
  Plus,
  Search,
  Settings,
  UserPlus,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react'

import { api } from '@settlr/backend/convex/_generated/api'
import type { FunctionReturnType } from 'convex/server'
import { formatDate, formatMoney } from '@settlr/shared/format'
import type { Currency } from '@settlr/shared/schemas'
import { highlightParts, matchesAll, searchWords } from '@settlr/shared/search'
import { APP_SECTIONS } from '#/components/app-nav'
import { CategoryIcon, groupColor, labelTint } from '#/components/category'
import { ExpenseDialog, type ExpenseTarget } from '#/components/expense-dialog'
import { PersonAvatar, SignedAmount } from '#/components/ledger'
import { useAppRouter } from '#/components/navigation-progress'
import { RobotIcon } from '#/components/robot-icon'
import { Button } from '#/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '#/components/ui/dialog'
import { cn } from '#/lib/utils'

// Universal search: a command palette over every signed-in page (Ctrl/⌘ K,
// or the search box in the top bar). It finds your friends, groups and
// expenses (`api.search.everything`), the app's pages and a few actions, and
// hands anything else to the AI assistant. Before you type it lists your
// recent searches, the pages and the actions.

type Results = FunctionReturnType<typeof api.search.everything>
type Tab = 'all' | 'expenses' | 'groups' | 'friends'

const DEBOUNCE_MS = 140
const RECENT_KEY = 'settlr:recent-searches'
const MAX_RECENT = 5

// Opening it from anywhere (the top bar's buttons).
const openers = new Set<() => void>()
export function openSearch() {
  for (const open of openers) open()
}

const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent)

/** The top bar's way in: a search box from `lg`, an icon button below. */
export function SearchButton() {
  const [mod, setMod] = useState('Ctrl')
  useEffect(() => setMod(isMac() ? '⌘' : 'Ctrl'), [])
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        aria-label="Search"
        onClick={openSearch}
        className="w-56 justify-start gap-2 font-normal text-faint max-lg:hidden xl:w-64"
      >
        <Search />
        <span className="flex-1 text-left">Search…</span>
        <kbd className="kbd">{mod} K</kbd>
      </Button>
      <Button variant="ghost" size="icon" aria-label="Search" onClick={openSearch} className="lg:hidden">
        <Search />
      </Button>
    </>
  )
}

/** The palette, mounted once by the app shell for a signed-in viewer. */
export function SearchPalette() {
  const [open, setOpen] = useState(false)
  // "Add an expense…" closes the palette and opens the expense dialog.
  const [adding, setAdding] = useState<{ target: ExpenseTarget; open: boolean } | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const show = () => setOpen(true)
    openers.add(show)
    function onKey(event: KeyboardEvent) {
      if (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey) && !event.altKey) {
        event.preventDefault()
        setOpen((current) => !current)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      openers.delete(show)
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          showCloseButton={false}
          initialFocus={inputRef}
          className="flex max-h-[min(36rem,80svh)] flex-col gap-0 overflow-hidden p-0 sm:max-w-150"
        >
          <DialogTitle className="sr-only">Search</DialogTitle>
          {open && (
            <Palette
              inputRef={inputRef}
              onClose={() => setOpen(false)}
              onAdd={(target) => {
                setOpen(false)
                setAdding({ target, open: true })
              }}
            />
          )}
        </DialogContent>
      </Dialog>
      {adding && (
        <ExpenseDialog
          target={adding.target}
          open={adding.open}
          onOpenChange={(next) => setAdding(next ? adding : { ...adding, open: false })}
        />
      )}
    </>
  )
}

type Entry = {
  key: string
  icon: React.ReactNode
  title: React.ReactNode
  subtitle?: React.ReactNode
  end?: React.ReactNode
  run: () => void
}
type Section = { label: string; entries: Array<Entry>; more?: { label: string; run: () => void } }

function Palette({
  inputRef,
  onClose,
  onAdd,
}: {
  inputRef: React.RefObject<HTMLInputElement | null>
  onClose: () => void
  onAdd: (target: ExpenseTarget) => void
}) {
  const router = useAppRouter()
  const id = useId()
  const [text, setText] = useState('')
  const [tab, setTab] = useState<Tab>('all')
  const [active, setActive] = useState(0)
  const [recent, setRecent] = useState<Array<string>>(readRecent)
  const listRef = useRef<HTMLDivElement>(null)

  const q = text.trim()
  const debounced = useDebounced(q, DEBOUNCE_MS)
  const { data } = useQuery({
    ...convexQuery(
      api.search.everything,
      debounced ? { q: debounced, limit: tab === 'expenses' ? 30 : 6 } : 'skip',
    ),
    placeholderData: keepPreviousData,
  })
  // While typing, the last results stay up until the new ones arrive.
  const results = q && data ? data : null
  const searching = Boolean(q) && (debounced !== q || !data || data.q !== debounced)

  function go(href: string) {
    remember(q)
    onClose()
    router.push(href)
  }
  function remember(query: string) {
    if (!query) return
    const next = [query, ...recent.filter((r) => r.toLowerCase() !== query.toLowerCase())].slice(
      0,
      MAX_RECENT,
    )
    setRecent(next)
    writeRecent(next)
  }

  const sections = buildSections({
    q,
    tab,
    results,
    recent,
    go,
    add: (target) => {
      remember(q)
      onAdd(target)
    },
    setText,
    setTab,
    clearRecent: () => {
      setRecent([])
      writeRecent([])
    },
  })
  const entries = sections.flatMap((s) => s.entries)
  const current = Math.min(active, Math.max(entries.length - 1, 0))

  // A new query or tab starts at the top.
  useEffect(() => setActive(0), [q, tab, results?.q])
  useEffect(() => {
    listRef.current
      ?.querySelector(`[data-index="${current}"]`)
      ?.scrollIntoView({ block: 'nearest' })
  }, [current])

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (entries.length === 0) return
      const step = event.key === 'ArrowDown' ? 1 : -1
      setActive((current + step + entries.length) % entries.length)
    } else if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
      event.preventDefault()
      entries[current]?.run()
    }
  }

  const counts = results && {
    expenses: results.expenses.length + (results.moreExpenses ? '+' : ''),
    groups: results.groups.length,
    friends: results.friends.length,
  }
  let index = 0

  return (
    <>
      <div className="flex h-12.5 shrink-0 items-center gap-2.5 border-b border-divider px-3.5">
        {searching ? (
          <LoaderCircle className="size-4.5 animate-spin text-faint" aria-hidden="true" />
        ) : (
          <Search className="size-4.5 text-faint" aria-hidden="true" />
        )}
        <input
          ref={inputRef}
          role="combobox"
          aria-label="Search"
          aria-expanded="true"
          aria-controls={`${id}-list`}
          aria-activedescendant={entries.length ? `${id}-${current}` : undefined}
          aria-autocomplete="list"
          autoComplete="off"
          spellCheck={false}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Search expenses, people, groups…"
          className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-dim max-sm:text-[16px]"
        />
        {text ? (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Clear search"
            onClick={() => {
              setText('')
              inputRef.current?.focus()
            }}
          >
            <X />
          </Button>
        ) : (
          <kbd className="kbd max-sm:hidden">Esc</kbd>
        )}
      </div>

      {q && counts && (
        <div role="group" aria-label="Show" className="flex shrink-0 gap-0.5 px-2.5 pt-2 pb-1">
          {(
            [
              ['all', 'All', null],
              ['expenses', 'Expenses', counts.expenses],
              ['groups', 'Groups', counts.groups],
              ['friends', 'Friends', counts.friends],
            ] as const
          ).map(([value, label, count]) => (
            <button
              key={value}
              type="button"
              aria-pressed={tab === value}
              onClick={() => {
                setTab(value)
                inputRef.current?.focus()
              }}
              className={cn(
                'flex h-6 items-center gap-1.5 rounded-md px-2.25 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground',
                tab === value && 'bg-raised text-foreground',
              )}
            >
              {label}
              {count !== null && <span className="text-2xs text-dim tabular-nums">{count}</span>}
            </button>
          ))}
        </div>
      )}

      <div
        ref={listRef}
        id={`${id}-list`}
        role="listbox"
        aria-label="Results"
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1.5 pb-1.5"
      >
        {sections.map((section) => (
          <div key={section.label} role="group" aria-label={section.label}>
            <div className="flex items-center justify-between px-2 pt-2.5 pb-1 text-2xs font-semibold tracking-[0.06em] text-faint uppercase">
              {section.label}
              {section.more && (
                <button
                  type="button"
                  onClick={section.more.run}
                  className="text-xs font-medium tracking-normal normal-case hover:text-foreground"
                >
                  {section.more.label}
                </button>
              )}
            </div>
            {section.entries.map((entry) => {
              const i = index++
              return (
                <div
                  key={entry.key}
                  id={`${id}-${i}`}
                  data-index={i}
                  role="option"
                  aria-selected={i === current}
                  onMouseMove={() => i !== current && setActive(i)}
                  onClick={entry.run}
                  className={cn(
                    'flex min-h-10 cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.25',
                    i === current && 'bg-tile ring-1 ring-border ring-inset',
                  )}
                >
                  {entry.icon}
                  <span className="grid min-w-0 flex-1">
                    <span className="truncate font-medium">{entry.title}</span>
                    {entry.subtitle && (
                      <span className="truncate text-xs text-faint">{entry.subtitle}</span>
                    )}
                  </span>
                  {entry.end && (
                    <span className="grid shrink-0 justify-items-end text-right">{entry.end}</span>
                  )}
                  <CornerDownLeft
                    aria-hidden="true"
                    className={cn('size-3.5 shrink-0 text-dim', i !== current && 'invisible')}
                  />
                </div>
              )
            })}
          </div>
        ))}
        {q && !searching && results && entries.length <= 1 && (
          <p className="px-2 pt-3 pb-1 text-center text-ui text-muted-foreground">
            Nothing matches “{q}”.
          </p>
        )}
      </div>

      <div className="flex h-9 shrink-0 items-center gap-3.5 border-t border-divider px-3.5 text-xs text-faint max-sm:hidden">
        <span className="flex items-center gap-1">
          <kbd className="kbd">↑</kbd>
          <kbd className="kbd">↓</kbd>
          to move
        </span>
        <span className="flex items-center gap-1">
          <kbd className="kbd">↵</kbd>
          to open
        </span>
        <span className="ml-auto">Searches everything you’re part of</span>
      </div>
    </>
  )
}

/** The palette's sections for what's typed (or the start screen). */
function buildSections({
  q,
  tab,
  results,
  recent,
  go,
  add,
  setText,
  setTab,
  clearRecent,
}: {
  q: string
  tab: Tab
  results: Results | null
  recent: Array<string>
  go: (href: string) => void
  add: (target: ExpenseTarget) => void
  setText: (text: string) => void
  setTab: (tab: Tab) => void
  clearRecent: () => void
}): Array<Section> {
  const pages: Array<{ to: string; label: string; icon: LucideIcon | typeof RobotIcon }> = [
    ...APP_SECTIONS.map(({ to, label, icon }) => ({ to, label, icon })),
    { to: '/settings', label: 'Settings', icon: Settings },
  ]
  const actions: Array<{ key: string; label: string; icon: LucideIcon; run: () => void }> = [
    { key: 'personal', label: 'Add a personal expense', icon: Plus, run: () => add({ kind: 'personal' }) },
    { key: 'group', label: 'New group', icon: Users, run: () => go('/groups/new') },
    { key: 'friend', label: 'Add a friend', icon: UserPlus, run: () => go('/friends') },
  ]

  if (!q) {
    const sections: Array<Section> = []
    if (recent.length > 0) {
      sections.push({
        label: 'Recent searches',
        entries: recent.map((r) => ({
          key: `recent:${r}`,
          icon: <Glyph icon={History} />,
          title: r,
          run: () => setText(r),
        })),
        more: { label: 'Clear', run: clearRecent },
      })
    }
    sections.push({
      label: 'Actions',
      entries: actions.map((a) => ({ key: a.key, icon: <Glyph icon={a.icon} />, title: a.label, run: a.run })),
    })
    sections.push({
      label: 'Go to',
      entries: pages.map((p) => ({
        key: `page:${p.to}`,
        icon: <Glyph icon={p.icon} />,
        title: p.label,
        run: () => go(p.to),
      })),
    })
    return sections
  }

  const needles = searchWords(q)
  const hq = results?.q ?? q
  const sections: Array<Section> = []
  if (results) {
    if ((tab === 'all' || tab === 'friends') && results.friends.length > 0) {
      sections.push({
        label: 'Friends',
        entries: results.friends.map((f) => ({
          key: `friend:${f.id}`,
          icon: <PersonAvatar name={f.name} size="sm" className="size-7" />,
          title: <Highlight text={f.name} q={hq} />,
          subtitle: f.email ?? 'Friend',
          end: <Balances balances={f.balances} />,
          run: () => go(`/friends/${f.id}`),
        })),
      })
    }
    if ((tab === 'all' || tab === 'groups') && results.groups.length > 0) {
      sections.push({
        label: 'Groups',
        entries: results.groups.map((g) => ({
          key: `group:${g.id}`,
          icon: (
            <span
              aria-hidden="true"
              className="grid size-7 shrink-0 place-items-center rounded-lg [&_svg]:size-3.75"
              style={labelTint(groupColor(g.id))}
            >
              <Users />
            </span>
          ),
          title: <Highlight text={g.name} q={hq} />,
          subtitle: g.matchedMember ? (
            <>
              With <Highlight text={g.matchedMember} q={hq} />
              {g.archived ? ' · Archived' : ''}
            </>
          ) : (
            `${g.memberCount} members${g.archived ? ' · Archived' : ''}`
          ),
          end: g.myNetCents ? (
            <>
              <SignedAmount cents={g.myNetCents} currency={g.currency} className="text-sm" />
              <span className="text-2xs text-faint">{g.myNetCents > 0 ? 'you’re owed' : 'you owe'}</span>
            </>
          ) : (
            <span className="text-xs text-faint">Settled up</span>
          ),
          run: () => go(`/groups/${g.id}`),
        })),
      })
    }
    if ((tab === 'all' || tab === 'expenses') && results.expenses.length > 0) {
      sections.push({
        label: 'Expenses',
        entries: results.expenses.map((e) => ({
          key: e.key,
          icon: <CategoryIcon category={e.category} customCategory={e.customCategory} />,
          title: <Highlight text={e.description} q={hq} />,
          subtitle: [
            e.where?.name ?? 'Personal',
            formatDate(e.date),
            e.source === 'personal' ? null : e.paidBy === 'You' ? 'you paid' : `${e.paidBy} paid`,
          ]
            .filter(Boolean)
            .join(' · '),
          end: (
            <>
              <span className="font-medium tabular-nums">{formatMoney(e.amountCents, e.currency)}</span>
              {e.shareCents !== e.amountCents && (
                <span className="text-2xs text-faint tabular-nums">
                  your share {formatMoney(e.shareCents, e.currency)}
                </span>
              )}
            </>
          ),
          run: () => go(expenseHref(e)),
        })),
        more:
          tab === 'all' && results.moreExpenses
            ? { label: 'See all', run: () => setTab('expenses') }
            : undefined,
      })
    }
  }

  if (tab === 'all') {
    const friend = results?.friends[0]
    const matched = [
      ...(friend
        ? [
            {
              key: `add:${friend.id}`,
              label: `Add an expense with ${friend.name}`,
              icon: Plus,
              run: () => add({ kind: 'friend', friend }),
            },
            {
              key: `settle:${friend.id}`,
              label: `Settle up with ${friend.name}`,
              icon: HandCoins,
              run: () => go(`/friends/${friend.id}?tab=payment`),
            },
          ]
        : []),
      ...actions.filter((a) => matchesAll(needles, a.label)),
    ]
    const pageMatches = pages.filter((p) => matchesAll(needles, p.label))
    if (pageMatches.length > 0) {
      sections.push({
        label: 'Go to',
        entries: pageMatches.map((p) => ({
          key: `page:${p.to}`,
          icon: <Glyph icon={p.icon} />,
          title: <Highlight text={p.label} q={q} />,
          run: () => go(p.to),
        })),
      })
    }
    sections.push({
      label: 'Actions',
      entries: [
        ...matched.map((a) => ({
          key: a.key,
          icon: <Glyph icon={a.icon} />,
          title: a.label,
          run: a.run,
        })),
        {
          key: 'assistant',
          icon: (
            <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary [&_svg]:size-3.75">
              <RobotIcon aria-hidden="true" />
            </span>
          ),
          title: <span className="text-primary">Ask the AI assistant about “{q}”</span>,
          end: <ArrowRight className="size-3.5 text-primary" aria-hidden="true" />,
          run: () => go(`/assistant?${new URLSearchParams({ prompt: q })}`),
        },
      ],
    })
  }
  return sections
}

/**
 * Where a found expense lives, filtered down to it: its group's or friend's
 * page, or the month of your personal expenses.
 */
export function expenseHref(e: Results['expenses'][number]) {
  const params = new URLSearchParams({ q: e.description })
  if (e.source === 'group') return `/groups/${e.where?.id}?${params}`
  if (e.source === 'friend') return `/friends/${e.where?.id}?${params}`
  return `/personal?month=${e.date.slice(0, 7)}&${params}`
}

function Highlight({ text, q }: { text: string; q: string }) {
  return highlightParts(text, q).map((part, i) =>
    part.match ? (
      <mark key={i} className="rounded-[3px] bg-primary-soft text-foreground">
        {part.text}
      </mark>
    ) : (
      part.text
    ),
  )
}

function Balances({ balances }: { balances: Partial<Record<string, number>> }) {
  const entries = Object.entries(balances).filter((e): e is [string, number] => Boolean(e[1]))
  if (entries.length === 0) return <span className="text-xs text-faint">Settled up</span>
  const [currency, cents] = entries[0]!
  return (
    <>
      <SignedAmount cents={cents} currency={currency as Currency} className="text-sm" />
      <span className="text-2xs text-faint">{cents > 0 ? 'owes you' : 'you owe'}</span>
    </>
  )
}

function Glyph({ icon: Icon }: { icon: LucideIcon | typeof RobotIcon }) {
  return (
    <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-raised text-muted-foreground [&_svg]:size-3.75">
      <Icon aria-hidden="true" />
    </span>
  )
}

function useDebounced<T>(value: T, ms: number) {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    // Clearing the box shouldn't wait.
    if (value === '' || value === debounced) {
      setDebounced(value)
      return
    }
    const timer = setTimeout(() => setDebounced(value), ms)
    return () => clearTimeout(timer)
  }, [value, ms, debounced])
  return debounced
}

function readRecent(): Array<string> {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? '[]')
    return Array.isArray(value)
      ? value.filter((r): r is string => typeof r === 'string').slice(0, MAX_RECENT)
      : []
  } catch {
    return []
  }
}

function writeRecent(recent: Array<string>) {
  try {
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(recent))
  } catch {
    // Storage is off (private window): the list just isn't kept.
  }
}
