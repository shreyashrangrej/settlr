import type { Category } from '@settlr/shared/schemas'
import type { Id } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'

// What you usually do with an expense, remembered per description and
// place (habits.ts offers it back). Written by the add mutations.

/** How a description is matched: trimmed, lowercased, spaces squeezed. */
export function habitKey(description: string) {
  return description.trim().toLowerCase().replace(/\s+/g, ' ')
}

export type Habit = {
  description: string
  category: Category
  customCategoryId?: Id<'categories'>
  paidBy?: string
  split?: 'equal' | 'full'
  splitAmong?: Array<string>
}

/** Where an expense went, as habits name it. */
export const habitTarget = {
  personal: 'personal',
  friend: (friendId: Id<'friends'>) => `friend:${friendId}`,
  group: (groupId: Id<'groups'>) => `group:${groupId}`,
}

/** Remembers (or refreshes) what `userId` did with this description here. */
export async function rememberHabit(
  ctx: MutationCtx,
  userId: string,
  target: string,
  habit: Habit,
) {
  const key = habitKey(habit.description)
  if (!key) return
  const row = await ctx.db
    .query('habits')
    .withIndex('by_userId_and_target_and_key', (q) =>
      q.eq('userId', userId).eq('target', target).eq('key', key),
    )
    .unique()
  // Undefined fields clear what was there (a split that isn't remembered).
  const fields = {
    description: habit.description.trim(),
    category: habit.category,
    customCategoryId: habit.customCategoryId,
    paidBy: habit.paidBy,
    split: habit.split,
    splitAmong: habit.splitAmong,
    lastUsedAt: Date.now(),
  }
  if (row) await ctx.db.patch('habits', row._id, { ...fields, count: row.count + 1 })
  else await ctx.db.insert('habits', { userId, target, key, ...fields, count: 1 })
}
