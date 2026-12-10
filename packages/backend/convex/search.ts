import { v } from 'convex/values'

import { matchesAll, searchWords as words } from '@settlr/shared/search'
import type { Doc } from './_generated/dataModel'
import { query } from './_generated/server'
import { friendItem, groupItem, personalItem, type MonthItem } from './expenses'
import { toFriend } from './friends'
import { myGroups, myNet, viewerMemberId } from './groups'
import { requireUser } from './lib/auth'
import { memberMap } from './lib/family'

// Universal search (the web's Ctrl/⌘ K palette and the Android app's search
// screen): your friends and groups by name (a group also by a member's
// name), and your expenses by description, from every source and all of
// their history. Settle-up payments aren't expenses, so they're left out.
//
// Expenses come from each table's full-text index, which ranks by relevance
// and prefix-matches the last word. It also returns rows matching only some
// of the words, so every row is then checked to have all of them.

const MAX_QUERY = 100
const MAX_FRIENDS = 500
const DEFAULT_LIMIT = 8
const MAX_LIMIT = 30
// Groups whose expenses are searched, most recently created first.
const MAX_GROUPS_SEARCHED = 100

type Friend = ReturnType<typeof toFriend>
type Group = {
  id: Doc<'groups'>['_id']
  name: string
  currency: Doc<'groups'>['currency']
  memberCount: number
  members: Array<string>
  /** The member whose name matched, when the group's own name didn't. */
  matchedMember: string | null
  myNetCents: number
  archived: boolean
}
type Expense = Omit<MonthItem, '_creationTime'>

export type SearchResults = {
  q: string
  friends: Array<Friend>
  groups: Array<Group>
  expenses: Array<Expense>
  /** More expenses matched than `limit`. */
  moreExpenses: boolean
}

/**
 * Everything of yours that matches `q`: up to `limit` friends, groups and
 * expenses (newest first). An empty query returns nothing.
 */
export const everything = query({
  args: { q: v.string(), limit: v.optional(v.number()) },
  handler: async (ctx, args): Promise<SearchResults> => {
    const { userId } = await requireUser(ctx)
    const q = args.q.trim().slice(0, MAX_QUERY)
    const needles = words(q)
    const limit = Math.max(1, Math.min(MAX_LIMIT, Math.floor(args.limit ?? DEFAULT_LIMIT)))
    if (needles.length === 0) {
      return { q, friends: [], groups: [], expenses: [], moreExpenses: false }
    }
    // The search index wants the words, not the punctuation around them.
    const text = needles.join(' ')
    // Rows matching only some words come back too, so read a few extra.
    const take = limit * 3 + 1

    const [friendRows, allGroups, personal, entries] = await Promise.all([
      ctx.db
        .query('friends')
        .withIndex('by_userId_and_lastActivityAt', (q) => q.eq('userId', userId))
        .order('desc')
        .take(MAX_FRIENDS),
      myGroups(ctx, userId),
      ctx.db
        .query('personalExpenses')
        .withSearchIndex('search_description', (s) =>
          s.search('description', text).eq('userId', userId),
        )
        .take(take),
      ctx.db
        .query('friendEntries')
        .withSearchIndex('search_description', (s) =>
          s.search('description', text).eq('userId', userId),
        )
        .take(take),
    ])

    const friendsById = new Map(friendRows.map((f) => [f._id, f]))
    const friends = friendRows.filter((f) => matchesAll(needles, f.name)).slice(0, limit)

    const groups: Array<Group> = []
    for (const group of allGroups) {
      const byName = matchesAll(needles, group.name)
      const member = byName ? null : group.members.find((m) => matchesAll(needles, m.name))
      if (!byName && !member) continue
      groups.push({
        id: group._id,
        name: group.name,
        currency: group.currency,
        memberCount: group.members.length,
        members: group.members.map((m) => m.name),
        matchedMember: member?.name ?? null,
        myNetCents: myNet(group, userId),
        archived: group.archived ?? false,
      })
    }
    // Active groups first, then those matched by their own name.
    groups.sort(
      (a, b) =>
        Number(a.archived) - Number(b.archived) ||
        Number(a.matchedMember !== null) - Number(b.matchedMember !== null),
    )

    const matchingPersonal = personal.filter((e) => matchesAll(needles, e.description))
    const matchingEntries = entries.filter(
      (e): e is Extract<Doc<'friendEntries'>, { kind: 'expense' }> =>
        e.kind === 'expense' && matchesAll(needles, e.description),
    )
    const missingFriendIds = [
      ...new Set(
        matchingEntries.map((e) => e.friendId).filter((id) => !friendsById.has(id)),
      ),
    ]
    const searchableGroups = allGroups
      .flatMap((group) => {
        if (group.expenseCount <= 0) return []
        const me = viewerMemberId(group, userId)
        return me ? [{ group, me }] : []
      })
      .slice(0, MAX_GROUPS_SEARCHED)

    const [members, missingFriends, groupHits] = await Promise.all([
      matchingPersonal.some((e) => e.familyMemberId !== undefined)
        ? memberMap(ctx, userId)
        : Promise.resolve(new Map<string, { id: string; name: string }>()),
      Promise.all(missingFriendIds.map((id) => ctx.db.get('friends', id))),
      Promise.all(
        searchableGroups.map(({ group, me }) =>
          ctx.db
            .query('groupExpenses')
            .withSearchIndex('search_description', (s) =>
              s.search('description', text).eq('groupId', group._id),
            )
            .take(take)
            .then((rows) => ({ group, me, rows })),
        ),
      ),
    ])

    for (const friend of missingFriends) {
      if (friend) friendsById.set(friend._id, friend)
    }

    const expenses: Array<MonthItem> = []
    for (const e of matchingPersonal) {
      expenses.push(personalItem(e, members))
    }
    for (const e of matchingEntries) {
      const friend = friendsById.get(e.friendId)
      if (friend && friend.userId === userId) expenses.push(friendItem(e, friend))
    }
    for (const { group, me, rows } of groupHits) {
      for (const e of rows) {
        if (matchesAll(needles, e.description)) expenses.push(groupItem(e, group, me))
      }
    }

    expenses.sort(
      (a, b) => b.date.localeCompare(a.date) || b._creationTime - a._creationTime,
    )
    return {
      q,
      friends: friends.map(toFriend),
      groups: groups.slice(0, limit),
      expenses: expenses.slice(0, limit).map(({ _creationTime: _, ...item }) => item),
      moreExpenses: expenses.length > limit,
    }
  },
})
