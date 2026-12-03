import { ConvexError, v } from 'convex/values'

import { MAX_FAMILY_MEMBERS } from '@settlr/shared/schemas'
import type { Doc, Id } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'
import { requirePro } from './plan'

// Family members (family.ts) on personal expenses: `familyMemberId` says
// who an expense was for. It's still your expense; nothing is split.

/**
 * The argument personal expense mutations take: a family member, null for
 * you, or left out (older Android releases) to keep what the
 * expense has.
 */
export const familyMemberArg = v.optional(v.union(v.id('familyMembers'), v.null()))

/**
 * The `familyMemberId` to save. Putting an expense on a family member needs
 * Pro; one it already has stays without it, so a downgrade never stops you
 * editing an expense.
 */
export async function familyField(
  ctx: QueryCtx,
  userId: string,
  arg: Id<'familyMembers'> | null | undefined,
  existing?: Id<'familyMembers'>,
): Promise<Id<'familyMembers'> | undefined> {
  if (arg === undefined) return existing
  if (arg === null) return undefined
  if (arg === existing) return existing
  const row = await ctx.db.get('familyMembers', arg)
  if (!row || row.userId !== userId) throw new ConvexError('That family member doesn’t exist.')
  await requirePro(ctx, userId, 'Family members are')
  return row._id
}

/** The caller's family members, by name. */
export async function familyMembers(ctx: QueryCtx, userId: string) {
  const rows = await ctx.db
    .query('familyMembers')
    .withIndex('by_userId', (q) => q.eq('userId', userId))
    .take(MAX_FAMILY_MEMBERS)
  return rows.sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }))
}

/** A family member as expenses show them. */
export function memberTag(row: Doc<'familyMembers'>) {
  return { id: row._id, name: row.name, relation: row.relation }
}
export type MemberTag = ReturnType<typeof memberTag>

/** The caller's family members by id, for tagging expenses in lists. */
export async function memberMap(ctx: QueryCtx, userId: string) {
  const rows = await familyMembers(ctx, userId)
  return new Map(rows.map((row) => [row._id as string, memberTag(row)]))
}
