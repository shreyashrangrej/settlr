import { ConvexError } from 'convex/values'
import { z } from 'zod'

import { formatMoney } from '@settlr/shared/format'
import { CATEGORIES, CURRENCIES, PAYMENT_METHODS, type Currency } from '@settlr/shared/schemas'
import { api, internal } from '../_generated/api'
import type { Id } from '../_generated/dataModel'
import type { ActionCtx } from '../_generated/server'
import type { ExpenseView } from './expenseView'
import type { ToolDefinition } from './openrouter'

// The assistant's tools. Each one's arguments are a zod schema: it validates
// what the model sends and, as JSON Schema, tells the model what to send.
// Writes go through the same public mutations as the forms (as the caller),
// and reads through the internal queries in convex/assistant.ts, so the
// assistant can do nothing the user couldn't do in the app.

/** The caller's friends and groups, for the model to pick from. */
export type Context = {
  name: string
  friends: Array<{ id: Id<'friends'>; name: string }>
  /** Family members (Settlr Pro): people the user pays for, nothing split. */
  family: Array<{ id: Id<'familyMembers'>; name: string }>
  groups: Array<{
    id: Id<'groups'>
    name: string
    currency: Currency
    meMemberId: string
    members: Array<{ id: string; name: string }>
  }>
}

export type Totals = Array<{ currency: Currency; cents: number; myShareCents: number }>

export type SearchResult = {
  expenses: Array<ExpenseView>
  // Every match, of which `expenses` are the newest.
  count: number
  totals: Totals
  byCategory: Array<{ key: string; currency: Currency; myShareCents: number }>
  byMonth: Array<{ key: string; currency: Currency; myShareCents: number }>
  // The search stopped early; there may be more matches.
  capped: boolean
}

/** What happened, for the chat to show under the reply. */
export type ChatEvent =
  | { type: 'added'; expense: ExpenseView }
  | { type: 'updated'; expense: ExpenseView; before: ExpenseView }
  | { type: 'found'; expenses: Array<ExpenseView>; count: number; totals: Totals; capped: boolean }
  // Proposed by the model; the user confirms it in the chat.
  | { type: 'delete'; expense: ExpenseView }
  // A new group or friend. `detail` is a line about it, `href` its page.
  | { type: 'created'; kind: 'group' | 'friend'; name: string; detail: string; href: string }
  // A settle-up payment, with a friend or between two group members. `from`
  // and `to` are names, or "You"; `where` is the friend or group, `balance`
  // a line about where things stand after it, `href` its page.
  | {
      type: 'payment'
      kind: 'friend' | 'group'
      from: string
      to: string
      amountCents: number
      currency: Currency
      date: string
      where: string
      balance: string
      href: string
    }

const fields = {
  description: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .describe('Short and capitalised, without the amount, e.g. "Tea" or "Dinner at Luigi’s"'),
  amount: z
    .number()
    .positive()
    .max(1_000_000)
    .describe('In the main unit of the currency, e.g. 12.5 for 12.50'),
  currency: z
    .enum(CURRENCIES)
    .optional()
    .describe('Only if the user names a currency; leave out for their default'),
  category: z.enum(CATEGORIES),
  // Plain strings keep the schema short; the functions check dates.
  date: z
    .string()
    .optional()
    .describe('YYYY-MM-DD, only if the user gives a date; leave out for today'),
  paid_with: z
    .enum(PAYMENT_METHODS)
    .optional()
    .describe('How it was paid: "cash", "upi" or "card" (a credit card). Only if the user says'),
}

export const tools = {
  add_personal_expense: {
    description:
      'Record spending that is just the user’s, not shared with anyone, including what they paid for a family member.',
    args: z.object({
      ...fields,
      for_family_member: z
        .string()
        .optional()
        .describe(
          'The family member’s name, from the family list, when the user paid for them (e.g. "medicines for Mom"). Leave out for the user’s own spending.',
        ),
    }),
  },
  add_friend_expense: {
    description: 'Record a one-on-one expense shared with one friend.',
    args: z.object({
      friend: z.string().describe('The friend’s name, from the list of friends'),
      ...fields,
      paid_by: z
        .enum(['me', 'friend'])
        .optional()
        .describe('Who paid: "me" (the user, the default) or "friend"'),
      split: z
        .enum(['equal', 'full'])
        .optional()
        .describe(
          '"equal" (the default): each owes half. "full": the person who didn’t pay owes all of it',
        ),
    }),
  },
  add_group_expense: {
    description: 'Record an expense in a group, in the group’s currency.',
    args: z.object({
      group: z.string().describe('The group’s name, from the list of groups'),
      description: fields.description,
      amount: fields.amount,
      category: fields.category,
      date: fields.date,
      paid_with: fields.paid_with,
      paid_by: z
        .string()
        .optional()
        .describe('The name of the member who paid; leave out if the user paid'),
      split_among: z
        .array(z.string())
        .optional()
        .describe('Names of the members sharing it equally; leave out for everyone'),
    }),
  },
  create_group: {
    description:
      'Create a group for splitting expenses among several people. The user is added as a member automatically. Members are just names: they don’t need to be friends or have Settlr accounts.',
    args: z.object({
      name: z.string().trim().min(1).max(60).describe('e.g. "Pune stay" or "Flat 4B"'),
      members: z
        .array(z.string().trim().min(1).max(40))
        .min(1)
        .max(19)
        .describe('Names of the other members, not including the user'),
      currency: z
        .enum(CURRENCIES)
        .optional()
        .describe('Only if the user names a currency; leave out for their default'),
    }),
  },
  add_friend: {
    description:
      'Add a friend, to share one-on-one expenses with. With an email, Settlr also sends them a friend request so you both see the same balance.',
    args: z.object({
      name: z.string().trim().min(1).max(60).describe('Their name, e.g. "Priya"'),
      email: z.string().optional().describe('Only if the user gives their email'),
    }),
  },
  search_expenses: {
    description:
      'Find the user’s expenses (personal, with friends and in groups), newest first, with totals over every match. Use it to answer questions about their spending, and to find an expense before changing or deleting it.',
    args: z.object({
      kind: z
        .enum(['personal', 'friend', 'group'])
        .optional()
        .describe('Only this kind of expense; leave out for all'),
      friend: z.string().optional().describe('Only expenses with this friend'),
      group: z.string().optional().describe('Only expenses in this group'),
      text: z.string().optional().describe('Words in the description, e.g. "tea"'),
      category: z.enum(CATEGORIES).optional(),
      date_from: z.string().optional().describe('YYYY-MM-DD, inclusive'),
      date_to: z.string().optional().describe('YYYY-MM-DD, inclusive'),
      min_amount: z.number().optional(),
      max_amount: z.number().optional(),
      limit: z
        .number()
        .int()
        .min(1)
        .max(50)
        .optional()
        .describe('How many to list (default 20, at most 50). Totals cover every match'),
    }),
  },
  update_expense: {
    description:
      'Change an expense, given its ref from search_expenses or from earlier in the conversation. Pass only what changes.',
    args: z.object({
      ref: z.string().describe('The expense’s ref, e.g. "personal:abc123"'),
      description: fields.description.optional(),
      amount: fields.amount.optional(),
      currency: z
        .enum(CURRENCIES)
        .optional()
        .describe('Personal and friend expenses only; group expenses use the group’s'),
      category: fields.category.optional(),
      date: z.string().optional().describe('YYYY-MM-DD'),
      paid_with: z
        .enum(PAYMENT_METHODS)
        .nullable()
        .optional()
        .describe('"cash", "upi" or "card"; null to clear it; leave out to keep it'),
      paid_by: z
        .string()
        .optional()
        .describe('Friend expense: "me" or "friend". Group expense: the member’s name, or "me"'),
      split: z.enum(['equal', 'full']).optional().describe('Friend expenses only'),
      split_among: z
        .array(z.string())
        .optional()
        .describe('Group expenses only: names of the members sharing it'),
    }),
  },
  record_payment: {
    description:
      'Record a settle-up payment: money one person paid another to pay back what they owed ("Sam paid me 500", "I paid Priya back"). It changes balances, not spending, so it isn’t an expense. Either with a friend (one on one), or between two members of a group.',
    args: z.object({
      friend: z
        .string()
        .optional()
        .describe('The friend, for a one-on-one payment. Give this or group, not both'),
      group: z
        .string()
        .optional()
        .describe('The group, for a payment between two of its members'),
      from: z.string().describe('Who paid: "me" (the user) or the person’s name'),
      to: z
        .string()
        .optional()
        .describe(
          'Who received it: "me" or a name. Leave out when it’s the user, or with a friend (it’s the other one of you)',
        ),
      amount: fields.amount
        .optional()
        .describe(
          'In the main unit of the currency. Leave out only when the user says they settled up in full: it then clears the whole balance between them',
        ),
      currency: z
        .enum(CURRENCIES)
        .optional()
        .describe(
          'Friend payments only, if the user names one; leave out for the currency of your balance with them. Group payments are in the group’s currency',
        ),
      date: fields.date,
      paid_with: fields.paid_with,
      note: z.string().trim().max(80).optional().describe('Friend payments only'),
    }),
  },
  budget_status: {
    description:
      'The user’s monthly budgets (overall and per category) against what they’ve spent in a month (their share of personal, friend and group expenses). Use it for questions like "am I over budget?" or "how much budget is left?".',
    args: z.object({
      month: z.string().regex(/^\d{4}-\d{2}$/).describe('YYYY-MM'),
    }),
  },
  delete_expense: {
    description:
      'Offer to delete an expense, given its ref. Nothing is deleted yet: the app shows the user a Delete button to confirm.',
    args: z.object({ ref: z.string().describe('The expense’s ref') }),
  },
}
export type ToolName = keyof typeof tools

export function isToolName(name: string): name is ToolName {
  return Object.hasOwn(tools, name)
}

export const toolDefinitions: Array<ToolDefinition> = Object.entries(tools).map(
  ([name, tool]) => {
    const { $schema: _, ...parameters } = z.toJSONSchema(tool.args)
    return { type: 'function', function: { name, description: tool.description, parameters } }
  },
)

// Finds someone or something the model named: an exact (case-insensitive)
// match, else a single one whose name starts with it or has it as a word.
// Otherwise says what went wrong, for the model to pass on.
function findByName<T extends { name: string }>(
  items: Array<T>,
  name: string,
  what: string,
): T | string {
  const needle = name.trim().toLowerCase()
  const exact = items.filter((item) => item.name.toLowerCase() === needle)
  if (exact.length === 1) return exact[0]
  const close = items.filter((item) => {
    const lower = item.name.toLowerCase()
    return lower.startsWith(needle) || lower.split(/\s+/).includes(needle)
  })
  if (close.length === 1) return close[0]
  if (close.length > 1) {
    return `“${name}” could be ${close.map((item) => item.name).join(' or ')}. Ask which one.`
  }
  return `There’s no ${what} called “${name}”.`
}

function isMe(who: string, context: Context) {
  return ['me', 'i', 'myself', 'you', context.name.toLowerCase()].includes(
    who.trim().toLowerCase(),
  )
}

// Group members by name, where "me" (and the like) is the user's member.
function memberFinder(
  context: Context,
  group: { name: string; meMemberId: string; members: Array<{ id: string; name: string }> },
) {
  return (who: string) =>
    isMe(who, context)
      ? group.members.find((m) => m.id === group.meMemberId)!
      : findByName(group.members, who, `member of ${group.name}`)
}

// Member ids for names, or the first error.
function memberIds(find: ReturnType<typeof memberFinder>, names: Array<string>) {
  const ids: Array<string> = []
  for (const name of names) {
    const member = find(name)
    if (typeof member === 'string') return member
    ids.push(member.id)
  }
  return ids
}

const toCents = (amount: number) => Math.round(amount * 100)

// An expense as the model sees it: amounts formatted, so it never has to do
// the maths.
export function forModel(e: ExpenseView) {
  return {
    ref: e.ref,
    kind: e.kind,
    description: e.description,
    amount: formatMoney(e.amountCents, e.currency),
    your_share: e.kind === 'personal' ? undefined : formatMoney(e.myShareCents, e.currency),
    category: e.categoryName,
    date: e.date,
    with: e.with ?? undefined,
    detail: e.detail ?? undefined,
    paid_with: e.paymentMethod ?? undefined,
  }
}

export type ToolOutcome = { result: Record<string, unknown>; events: Array<ChatEvent> }

export const fail = (error: string): ToolOutcome => ({ result: { ok: false, error }, events: [] })

// Reloads the friends and groups in place, so later tool calls in the same
// reply find what was just created.
async function refreshContext(ctx: ActionCtx, context: Context) {
  const fresh: Context = await ctx.runQuery(internal.assistant.context, {})
  context.friends = fresh.friends
  context.family = fresh.family
  context.groups = fresh.groups
}

async function viewOf(ctx: ActionCtx, ref: string): Promise<ExpenseView> {
  const expense = await ctx.runQuery(internal.assistant.expense, { ref })
  if (!expense) throw new ConvexError('That expense doesn’t exist.')
  return expense.view
}

async function added(ctx: ActionCtx, ref: string): Promise<ToolOutcome> {
  const expense = await viewOf(ctx, ref)
  return { result: { ok: true, added: forModel(expense) }, events: [{ type: 'added', expense }] }
}

// "₹1,200.00" with a direction, from the user's side: positive means
// they're owed.
function balanceLine(cents: number, currency: Currency, other: string) {
  if (cents === 0) return `You and ${other} are square`
  return cents > 0
    ? `${other} owes you ${formatMoney(cents, currency)}`
    : `You owe ${other} ${formatMoney(-cents, currency)}`
}

async function recordPayment(
  ctx: ActionCtx,
  context: Context,
  defaults: { today: string; currency: Currency },
  a: z.infer<typeof tools.record_payment.args>,
): Promise<ToolOutcome> {
  if (Boolean(a.friend) === Boolean(a.group)) {
    return fail('Say whether the payment is with a friend or in a group (one of them).')
  }
  const date = a.date ?? defaults.today

  if (a.friend) {
    const found = findByName(context.friends, a.friend, 'friend')
    if (typeof found === 'string') return fail(found)
    const friend = await ctx.runQuery(api.friends.get, { friendId: found.id })
    if (!friend) return fail(`There’s no friend called “${a.friend}”.`)
    const side = (who: string) => {
      const lower = who.trim().toLowerCase()
      if (isMe(lower, context)) return 'me' as const
      if (lower === 'friend' || findByName([friend], who, 'friend') === friend) return 'friend' as const
      return null
    }
    const paidBy = side(a.from)
    if (!paidBy) return fail(`“${a.from}” isn’t you or ${friend.name}.`)
    if (a.to !== undefined) {
      const to = side(a.to)
      if (!to) return fail(`“${a.to}” isn’t you or ${friend.name}.`)
      if (to === paidBy) return fail('A payment goes from one of you to the other.')
    }
    // The balance it settles: the one currency you have with them, unless
    // the user named another.
    const owing = Object.entries(friend.balances).filter(([, cents]) => cents) as Array<
      [Currency, number]
    >
    const currency = a.currency ?? (owing.length === 1 ? owing[0][0] : defaults.currency)
    const balance = friend.balances[currency] ?? 0 // positive: they owe you
    let amountCents: number
    if (a.amount !== undefined) {
      amountCents = toCents(a.amount)
    } else {
      // Settling in full: whoever owes pays it all.
      const owed = paidBy === 'friend' ? balance : -balance
      if (owed <= 0) {
        return fail(
          `There’s nothing for ${paidBy === 'me' ? 'you' : friend.name} to pay back in ${currency} (${balanceLine(balance, currency, friend.name)}). Ask for the amount.`,
        )
      }
      amountCents = owed
    }
    await ctx.runMutation(api.friends.addPayment, {
      friendId: friend.id,
      amountCents,
      currency,
      paidBy,
      note: a.note?.trim() || undefined,
      date,
      paymentMethod: a.paid_with,
    })
    const after = (await ctx.runQuery(api.friends.get, { friendId: friend.id }))?.balances[currency] ?? 0
    const line = balanceLine(after, currency, friend.name)
    const from = paidBy === 'me' ? 'You' : friend.name
    const to = paidBy === 'me' ? friend.name : 'You'
    return {
      result: {
        ok: true,
        recorded_payment: { from, to, amount: formatMoney(amountCents, currency), date, paid_with: a.paid_with },
        balance_now: line,
      },
      events: [
        {
          type: 'payment',
          kind: 'friend',
          from,
          to,
          amountCents,
          currency,
          date,
          where: friend.name,
          balance: line,
          href: `/friends/${friend.id}`,
        },
      ],
    }
  }

  const found = findByName(context.groups, a.group!, 'group')
  if (typeof found === 'string') return fail(found)
  if (a.currency && a.currency !== found.currency) {
    return fail(`Payments in ${found.name} are always in ${found.currency}.`)
  }
  const find = memberFinder(context, found)
  const payer = find(a.from)
  if (typeof payer === 'string') return fail(payer)
  const payee = find(a.to ?? 'me')
  if (typeof payee === 'string') return fail(payee)
  if (payer.id === payee.id) {
    return fail(
      a.to === undefined
        ? 'Who did they pay? Ask who received it.'
        : 'A payment goes from one person to another.',
    )
  }
  let amountCents: number
  if (a.amount !== undefined) {
    amountCents = toCents(a.amount)
  } else {
    // Settling in full: what the group's settle-up plan has this person
    // paying the other.
    const group = await ctx.runQuery(api.groups.get, { groupId: found.id })
    const planned = group?.settlements.find((s) => s.from === payer.id && s.to === payee.id)
    if (!planned) {
      return fail(
        `${found.name}’s settle-up plan has nothing from ${payer.name} to ${payee.name}. Ask for the amount.`,
      )
    }
    amountCents = planned.amountCents
  }
  await ctx.runMutation(api.groups.addPayment, {
    groupId: found.id,
    from: payer.id,
    to: payee.id,
    amountCents,
    date,
    paymentMethod: a.paid_with,
  })
  const group = await ctx.runQuery(api.groups.get, { groupId: found.id })
  const myNet = group?.members.find((m) => m.id === found.meMemberId)?.netCents ?? 0
  const line =
    myNet === 0
      ? `You’re square in ${found.name}`
      : myNet > 0
        ? `You’re owed ${formatMoney(myNet, found.currency)} in ${found.name}`
        : `You owe ${formatMoney(-myNet, found.currency)} in ${found.name}`
  const name = (m: { id: string; name: string }) => (m.id === found.meMemberId ? 'You' : m.name)
  return {
    result: {
      ok: true,
      recorded_payment: {
        from: name(payer),
        to: name(payee),
        amount: formatMoney(amountCents, found.currency),
        group: found.name,
        date,
        paid_with: a.paid_with,
      },
      balance_now: line,
    },
    events: [
      {
        type: 'payment',
        kind: 'group',
        from: name(payer),
        to: name(payee),
        amountCents,
        currency: found.currency,
        date,
        where: found.name,
        balance: line,
        href: `/groups/${found.id}`,
      },
    ],
  }
}

/**
 * Runs one tool call. Returns what to tell the model and what to show in
 * the chat. Throws ConvexError for problems the user can fix.
 */
export async function runTool(
  ctx: ActionCtx,
  context: Context,
  defaults: { today: string; currency: Currency },
  name: ToolName,
  rawArgs: unknown,
): Promise<ToolOutcome> {
  switch (name) {
    case 'add_personal_expense': {
      const parsed = tools[name].args.safeParse(rawArgs)
      if (!parsed.success) return fail(z.prettifyError(parsed.error))
      const a = parsed.data
      const member = a.for_family_member
        ? findByName(context.family, a.for_family_member, 'family member')
        : undefined
      if (typeof member === 'string') return fail(member)
      const id = await ctx.runMutation(api.personal.add, {
        description: a.description,
        amountCents: toCents(a.amount),
        currency: a.currency ?? defaults.currency,
        category: a.category,
        date: a.date ?? defaults.today,
        familyMemberId: member?.id,
        paymentMethod: a.paid_with,
      })
      return await added(ctx, `personal:${id}`)
    }

    case 'add_friend_expense': {
      const parsed = tools[name].args.safeParse(rawArgs)
      if (!parsed.success) return fail(z.prettifyError(parsed.error))
      const a = parsed.data
      const friend = findByName(context.friends, a.friend, 'friend')
      if (typeof friend === 'string') return fail(friend)
      const id = await ctx.runMutation(api.friends.addExpense, {
        friendId: friend.id,
        description: a.description,
        amountCents: toCents(a.amount),
        currency: a.currency ?? defaults.currency,
        category: a.category,
        date: a.date ?? defaults.today,
        paidBy: a.paid_by ?? 'me',
        split: a.split ?? 'equal',
        paymentMethod: a.paid_with,
      })
      return await added(ctx, `friend:${id}`)
    }

    case 'add_group_expense': {
      const parsed = tools[name].args.safeParse(rawArgs)
      if (!parsed.success) return fail(z.prettifyError(parsed.error))
      const a = parsed.data
      const group = findByName(context.groups, a.group, 'group')
      if (typeof group === 'string') return fail(group)
      const find = memberFinder(context, group)
      const payer = find(a.paid_by ?? 'me')
      if (typeof payer === 'string') return fail(payer)
      const splitAmong = a.split_among?.length
        ? memberIds(find, a.split_among)
        : group.members.map((m) => m.id)
      if (typeof splitAmong === 'string') return fail(splitAmong)
      const id = await ctx.runMutation(api.groups.addExpense, {
        groupId: group.id,
        description: a.description,
        amountCents: toCents(a.amount),
        category: a.category,
        date: a.date ?? defaults.today,
        paidBy: payer.id,
        splitAmong,
        paymentMethod: a.paid_with,
      })
      return await added(ctx, `group:${id}`)
    }

    case 'create_group': {
      const parsed = tools[name].args.safeParse(rawArgs)
      if (!parsed.success) return fail(z.prettifyError(parsed.error))
      const a = parsed.data
      const taken = context.groups.find((g) => g.name.toLowerCase() === a.name.toLowerCase())
      if (taken) return fail(`There’s already a group called ${taken.name}. Use it, or pick another name.`)
      // The user is added for them.
      const members = a.members.filter((m) => !isMe(m, context))
      const currency = a.currency ?? defaults.currency
      const id = await ctx.runMutation(api.groups.create, { name: a.name, currency, members })
      await refreshContext(ctx, context)
      const group = context.groups.find((g) => g.id === id)
      const names = group ? group.members.map((m) => m.name) : [context.name, ...members]
      return {
        result: { ok: true, created_group: { name: group?.name ?? a.name, currency, members: names } },
        events: [
          {
            type: 'created',
            kind: 'group',
            name: group?.name ?? a.name,
            detail: `${currency} · ${names.join(', ')}`,
            href: `/groups/${id}`,
          },
        ],
      }
    }

    case 'add_friend': {
      const parsed = tools[name].args.safeParse(rawArgs)
      if (!parsed.success) return fail(z.prettifyError(parsed.error))
      const a = parsed.data
      const id = await ctx.runMutation(api.friends.create, {
        name: a.name,
        email: a.email?.trim() || undefined,
      })
      await refreshContext(ctx, context)
      const friend = context.friends.find((f) => f.id === id)
      const requested = Boolean(a.email?.trim())
      return {
        result: {
          ok: true,
          added_friend: friend?.name ?? a.name,
          note: requested ? 'A friend request was sent to their email.' : undefined,
        },
        events: [
          {
            type: 'created',
            kind: 'friend',
            name: friend?.name ?? a.name,
            detail: requested ? 'Friend request sent' : 'Friend',
            href: `/friends/${id}`,
          },
        ],
      }
    }

    case 'search_expenses': {
      const parsed = tools[name].args.safeParse(rawArgs)
      if (!parsed.success) return fail(z.prettifyError(parsed.error))
      const a = parsed.data
      const friend = a.friend ? findByName(context.friends, a.friend, 'friend') : undefined
      if (typeof friend === 'string') return fail(friend)
      const group = a.group ? findByName(context.groups, a.group, 'group') : undefined
      if (typeof group === 'string') return fail(group)
      const found: SearchResult = await ctx.runQuery(internal.assistant.search, {
        kind: a.kind,
        friendId: friend?.id,
        groupId: group?.id,
        text: a.text,
        category: a.category,
        from: a.date_from,
        to: a.date_to,
        minCents: a.min_amount === undefined ? undefined : toCents(a.min_amount),
        maxCents: a.max_amount === undefined ? undefined : toCents(a.max_amount),
        limit: a.limit ?? 20,
      })
      return {
        result: {
          ok: true,
          count: found.count,
          more_not_searched: found.capped || undefined,
          totals: found.totals.map((t) => ({
            currency: t.currency,
            total: formatMoney(t.cents, t.currency),
            your_share: formatMoney(t.myShareCents, t.currency),
          })),
          your_share_by_category: found.byCategory.map((r) => ({
            category: r.key,
            your_share: formatMoney(r.myShareCents, r.currency),
          })),
          your_share_by_month: found.byMonth.map((r) => ({
            month: r.key,
            your_share: formatMoney(r.myShareCents, r.currency),
          })),
          expenses: found.expenses.map(forModel),
          note:
            found.count > found.expenses.length
              ? `Listing the newest ${found.expenses.length} of ${found.count}.`
              : undefined,
        },
        events: [
          {
            type: 'found',
            expenses: found.expenses,
            count: found.count,
            totals: found.totals,
            capped: found.capped,
          },
        ],
      }
    }

    case 'update_expense': {
      const parsed = tools[name].args.safeParse(rawArgs)
      if (!parsed.success) return fail(z.prettifyError(parsed.error))
      const a = parsed.data
      const current = await ctx.runQuery(internal.assistant.expense, { ref: a.ref })
      if (!current) return fail('There’s no expense with that ref. Search for it first.')
      const before = current.view
      const common = {
        description: a.description ?? before.description,
        amountCents: a.amount === undefined ? before.amountCents : toCents(a.amount),
        category: a.category ?? before.category,
        date: a.date ?? before.date,
        // Left out, each update keeps how it was paid.
        paymentMethod: a.paid_with,
      }

      if (current.kind === 'personal') {
        if (a.paid_by || a.split || a.split_among) {
          return fail('A personal expense has no payer or split.')
        }
        await ctx.runMutation(api.personal.update, {
          expenseId: current.id,
          ...common,
          currency: a.currency ?? before.currency,
          receiptId: current.receiptId,
          tags: current.tags,
        })
      } else if (current.kind === 'friend') {
        if (a.split_among) return fail('A friend expense is split with one friend, not members.')
        let paidBy = current.paidBy
        if (a.paid_by) {
          const who = a.paid_by.trim().toLowerCase()
          if (isMe(who, context)) paidBy = 'me'
          else if (who === 'friend' || who === before.with?.toLowerCase()) paidBy = 'friend'
          else return fail(`“${a.paid_by}” isn’t you or ${before.with}.`)
        }
        await ctx.runMutation(api.friends.updateExpense, {
          entryId: current.id,
          ...common,
          currency: a.currency ?? before.currency,
          paidBy,
          split: a.split ?? current.split,
          // An exact split keeps what the other person owes, capped at the amount.
          owedCents:
            (a.split ?? current.split) === 'exact'
              ? Math.min(current.owedCents ?? 0, common.amountCents)
              : undefined,
          receiptId: current.receiptId,
          tags: current.tags,
        })
      } else {
        if (a.split) return fail('Group expenses are split equally between chosen members.')
        if (a.currency && a.currency !== before.currency) {
          return fail(`Expenses in ${before.with} are always in ${before.currency}.`)
        }
        const find = memberFinder(context, {
          name: before.with ?? 'the group',
          meMemberId: current.meMemberId,
          members: current.members,
        })
        const payer = a.paid_by ? find(a.paid_by) : { id: current.paidBy }
        if (typeof payer === 'string') return fail(payer)
        const splitAmong = a.split_among?.length
          ? memberIds(find, a.split_among)
          : current.splitAmong
        if (typeof splitAmong === 'string') return fail(splitAmong)
        // A custom split stays unless new people are named; exact amounts
        // and itemised bills can't follow a new total.
        const keepSplit = current.split && !a.split_among?.length ? current.split : undefined
        if (
          keepSplit &&
          common.amountCents !== before.amountCents &&
          (keepSplit.mode === 'exact' || keepSplit.mode === 'items')
        ) {
          return fail(
            'This expense is split by exact amounts or items, so change its amount in the app.',
          )
        }
        await ctx.runMutation(api.groups.updateExpense, {
          expenseId: current.id,
          ...common,
          paidBy: payer.id,
          splitAmong,
          split: keepSplit,
          original: common.amountCents === before.amountCents ? current.original : undefined,
          tags: current.tags,
          receiptId: current.receiptId,
        })
      }

      const expense = await viewOf(ctx, a.ref)
      return {
        result: { ok: true, before: forModel(before), after: forModel(expense) },
        events: [{ type: 'updated', expense, before }],
      }
    }

    case 'record_payment': {
      const parsed = tools[name].args.safeParse(rawArgs)
      if (!parsed.success) return fail(z.prettifyError(parsed.error))
      return await recordPayment(ctx, context, defaults, parsed.data)
    }

    case 'budget_status': {
      const parsed = tools[name].args.safeParse(rawArgs)
      if (!parsed.success) return fail(z.prettifyError(parsed.error))
      const budgets = await ctx.runQuery(api.budgets.list, {})
      const spending = await ctx.runQuery(api.budgets.monthSpending, { month: parsed.data.month })
      const currencies = new Set([...budgets.map((b) => b.currency), ...spending.map((s) => s.currency)])
      return {
        result: {
          ok: true,
          month: parsed.data.month,
          currencies: [...currencies].map((code) => {
            const budget = budgets.find((b) => b.currency === code)
            const spent = spending.find((s) => s.currency === code)
            const by = spent?.byCategory ?? {}
            return {
              currency: code,
              spent: formatMoney(spent?.total ?? 0, code),
              budget: budget ? formatMoney(budget.amountCents, code) : null,
              left: budget ? formatMoney(budget.amountCents - (spent?.total ?? 0), code) : null,
              categories: Object.entries(by).map(([category, cents]) => ({
                category,
                spent: formatMoney(cents, code),
                limit:
                  budget?.byCategory[category] !== undefined
                    ? formatMoney(budget.byCategory[category], code)
                    : null,
              })),
            }
          }),
        },
        events: [],
      }
    }

    case 'delete_expense': {
      const parsed = tools[name].args.safeParse(rawArgs)
      if (!parsed.success) return fail(z.prettifyError(parsed.error))
      const current = await ctx.runQuery(internal.assistant.expense, { ref: parsed.data.ref })
      if (!current) return fail('There’s no expense with that ref. Search for it first.')
      return {
        result: {
          ok: true,
          awaiting_confirmation: true,
          expense: forModel(current.view),
          note: 'Not deleted yet. The user confirms with the Delete button shown under your reply.',
        },
        events: [{ type: 'delete', expense: current.view }],
      }
    }
  }
}

/**
 * Deletes an expense for real, for clients that confirm destructive tools
 * with the user themselves (MCP). The chat only offers it (`delete_expense`
 * in `runTool`).
 */
export async function deleteExpense(ctx: ActionCtx, rawArgs: unknown): Promise<ToolOutcome> {
  const parsed = tools.delete_expense.args.safeParse(rawArgs)
  if (!parsed.success) return fail(z.prettifyError(parsed.error))
  const current = await ctx.runQuery(internal.assistant.expense, { ref: parsed.data.ref })
  if (!current) return fail('There’s no expense with that ref. Search for it first.')
  if (current.kind === 'personal') {
    await ctx.runMutation(api.personal.remove, { expenseId: current.id })
  } else if (current.kind === 'friend') {
    await ctx.runMutation(api.friends.removeEntry, { entryId: current.id })
  } else {
    await ctx.runMutation(api.groups.removeExpense, { expenseId: current.id })
  }
  return { result: { ok: true, deleted: forModel(current.view) }, events: [] }
}
