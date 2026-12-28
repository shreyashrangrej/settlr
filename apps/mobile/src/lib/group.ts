import type { FunctionReturnType } from 'convex/server'
import type { api } from '@settlr/backend/convex/_generated/api'

// A group's pages, free of React: editing its members, budget suggestions
// and what its activity says.

export const MAX_MEMBERS = 20

/** A member on Edit group. `id` is only set for ones already in the group. */
export type EditMember = {
  key: string
  id?: string
  name: string
  /** The connected friend they are; null for nobody, undefined to leave their account as it is. */
  friendId: string | null | undefined
}

type Saved = { id: string; name: string; linked: boolean; paidCents: number; owedCents: number; settledCents?: number }

/** Members who are part of an expense or a payment: they can't be removed. */
export const onLedger = (m: Saved) => m.paidCents !== 0 || m.owedCents !== 0 || (m.settledCents ?? 0) !== 0

/**
 * The members as `groups.update` takes them. An account that wasn't changed
 * is left out, so people who joined by link keep theirs.
 */
export function memberArgs(members: Array<EditMember>) {
  return members.map((m) => ({
    ...(m.id ? { id: m.id } : {}),
    name: m.name.trim(),
    ...(m.friendId === undefined ? {} : { friendId: m.friendId }),
  }))
}

/** Why the group can't be saved like this, or null. */
export function membersProblem(name: string, members: Array<EditMember>) {
  if (!name.trim()) return 'Give the group a name.'
  if (members.some((m) => !m.name.trim())) return 'Every member needs a name.'
  if (members.length < 2) return 'A group needs at least two members.'
  if (members.length > MAX_MEMBERS) return `A group can have up to ${MAX_MEMBERS} people.`
  const names = members.map((m) => m.name.trim().toLowerCase())
  const twice = members.find((_, i) => names.indexOf(names[i]!) !== i)
  return twice ? `${twice.name.trim()} is in the group twice.` : null
}

/** Four round budgets, from just over what's spent. */
export function budgetIdeas(spentCents: number) {
  const spent = Math.max(spentCents, 1_000_00)
  const step = 5 * 10 ** (Math.floor(Math.log10(spent)) - 1)
  const first = (Math.floor(spent / step) + 1) * step
  return [first, first + step, first + 2 * step, first + 4 * step]
}

type Activity = FunctionReturnType<typeof api.groups.activity>[number]

const VERBS: Partial<Record<Activity['kind'], string>> = {
  expense_added: 'added',
  expense_updated: 'edited',
  expense_deleted: 'deleted',
  expense_restored: 'restored',
  payment_added: 'recorded',
  comment: 'commented',
}

/** "Priya edited Dinner": who, the verb, and what. A lowercase first letter reads on in the sentence. */
export function activityLine(a: Pick<Activity, 'actorName' | 'kind' | 'description'>) {
  const verb = VERBS[a.kind]
  if (a.kind === 'comment') return { who: a.actorName, verb: 'commented', what: a.description.replace(/^On /, 'on ') }
  if (verb) return { who: a.actorName, verb, what: a.description }
  return { who: a.actorName, verb: '', what: a.description.charAt(0).toLowerCase() + a.description.slice(1) }
}
