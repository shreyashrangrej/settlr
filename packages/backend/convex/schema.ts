import { defineSchema, defineTable } from 'convex/server'
import { v } from 'convex/values'

import {
  assetKind,
  category,
  currency,
  customCategory,
  familyRelation,
  frequency,
  groupSplit,
  original,
  paymentMethod,
  tags,
} from './lib/validators'

// Every row belongs to one signed-in user (`userId` is their Convex
// `tokenIdentifier`). Friends and group members are people the owner tracks
// by name; they don't need a Settlr account. They can be linked to one:
//
// - A friend request (by email) that's accepted links two friend rows, one
//   per person (`linkedUserId`, `counterpartId`). Their one-on-one ledger is
//   then kept in both: every entry is mirrored into the other row from that
//   person's side (`mirrorId` pairs them), so each user still only reads
//   their own rows.
// - A group member can be linked to a Settlr user (`members[].userId`); the
//   `groupMembers` table indexes which groups each linked user is in.
//
// Totals that pages show on every load (friend balances, group member
// totals, group insights) are kept on the parent document and updated in the
// same mutation as each expense or payment, so reads never scan a whole
// ledger. `convex/lib/ledger.ts` owns that math.
export default defineSchema({
  friends: defineTable({
    userId: v.string(),
    name: v.string(),
    email: v.optional(v.string()),
    // Currency code -> cents. Positive: the friend owes you.
    balances: v.record(v.string(), v.number()),
    // Currency code -> running shared expense totals so `friends.summary`
    // reads 1 doc instead of scanning up to 2,001 `friendEntries`. Optional
    // for backwards compatibility with pre-existing rows before backfill.
    expenseSummary: v.optional(
      v.record(
        v.string(),
        v.object({
          count: v.number(),
          totalCents: v.number(),
          shareCents: v.number(),
        }),
      ),
    ),
    lastActivityAt: v.number(),
    // Set once a friend request is accepted: the friend's user id and their
    // row for you.
    linkedUserId: v.optional(v.string()),
    counterpartId: v.optional(v.id('friends')),
    // The friend request sent from this row, if it hasn't been accepted.
    request: v.optional(v.union(v.literal('pending'), v.literal('declined'))),
    // Their UPI id (name@bank), for "Pay with UPI" when they aren't linked.
    upiId: v.optional(v.string()),
    // When you last sent them a payment reminder.
    lastRemindedAt: v.optional(v.number()),
  })
    .index('by_userId', ['userId'])
    .index('by_userId_and_lastActivityAt', ['userId', 'lastActivityAt']),

  // One-on-one ledger with a friend: shared expenses and settle-up payments.
  friendEntries: defineTable(
    v.union(
      v.object({
        kind: v.literal('expense'),
        userId: v.string(),
        friendId: v.id('friends'),
        description: v.string(),
        amountCents: v.number(),
        currency,
        category,
        customCategory: v.optional(customCategory),
        paidBy: v.union(v.literal('me'), v.literal('friend')),
        // 'equal': each owes half. 'full': the other person owes all of it.
        // 'exact': the other person owes `owedCents`.
        split: v.union(v.literal('equal'), v.literal('full'), v.literal('exact')),
        owedCents: v.optional(v.number()),
        tags,
        recurringId: v.optional(v.id('recurring')),
        date: v.string(),
        // The same entry in the linked friend's ledger.
        mirrorId: v.optional(v.id('friendEntries')),
        // Shared with the twin: both entries point at the same receipt.
        receiptId: v.optional(v.id('receipts')),
        // How whoever paid paid it (cash, UPI, card); the twin has the same.
        paymentMethod: v.optional(paymentMethod),
        // When you paid: your credit card it went on. Never mirrored: each
        // twin keeps its own owner's card.
        creditCardId: v.optional(v.id('creditCards')),
        // When you paid by UPI: your bank account it came from, and what it
        // took off its balance (in the bank's currency). Never mirrored.
        bankAccountId: v.optional(v.id('bankAccounts')),
        bankCents: v.optional(v.number()),
      }),
      v.object({
        kind: v.literal('payment'),
        userId: v.string(),
        friendId: v.id('friends'),
        amountCents: v.number(),
        currency,
        // Who handed the money over.
        paidBy: v.union(v.literal('me'), v.literal('friend')),
        note: v.optional(v.string()),
        date: v.string(),
        mirrorId: v.optional(v.id('friendEntries')),
        // Recorded by the other person in a linked friendship and not yet
        // confirmed by whoever received the money. Balances already count it;
        // rejecting it deletes it.
        unconfirmed: v.optional(v.boolean()),
        // The Settlr user who recorded it.
        recordedBy: v.optional(v.string()),
        paymentMethod: v.optional(paymentMethod),
        // When you paid by UPI, like an expense's.
        bankAccountId: v.optional(v.id('bankAccounts')),
        bankCents: v.optional(v.number()),
      }),
    ),
  )
    .index('by_friendId_and_date', ['friendId', 'date'])
    // In the order they were recorded, for settled history (lib/settled.ts).
    .index('by_friendId', ['friendId'])
    .index('by_friendId_and_amountCents', ['friendId', 'amountCents'])
    // The ledger's category and "paid by" filters, newest first.
    .index('by_friendId_and_category_and_date', ['friendId', 'category', 'date'])
    .index('by_friendId_and_paidBy_and_date', ['friendId', 'paidBy', 'date'])
    .index('by_userId_and_date', ['userId', 'date'])
    // Every expense in one of your categories, to update when you rename it.
    .index('by_customCategory_id', ['customCategory.id'])
    .index('by_creditCardId_and_date', ['creditCardId', 'date'])
    .index('by_bankAccountId_and_date', ['bankAccountId', 'date'])
    // What a recurring expense has added.
    .index('by_recurringId', ['recurringId'])
    // Only expenses have a description, so a text search finds no payments.
    .searchIndex('search_description', {
      searchField: 'description',
      // `userId` for universal search (search.ts), across every friend.
      filterFields: ['friendId', 'category', 'paidBy', 'userId'],
    }),

  // Sent from a friend row that has an email. Matched to the recipient by
  // email, so it waits for them even if they haven't signed up yet.
  friendRequests: defineTable({
    fromUserId: v.string(),
    fromName: v.string(),
    fromEmail: v.string(),
    fromFriendId: v.id('friends'),
    // `emailKey` of the address (older rows: the address, lowercased).
    toEmail: v.string(),
    status: v.union(v.literal('pending'), v.literal('accepted'), v.literal('declined')),
  })
    .index('by_toEmail_and_status', ['toEmail', 'status'])
    .index('by_fromFriendId', ['fromFriendId']),

  // Things that happened to you: someone split an expense with you, recorded
  // a payment, or accepted your friend request. Amounts are from your side.
  notifications: defineTable({
    userId: v.string(),
    kind: v.union(
      v.literal('friend_expense'),
      v.literal('friend_payment'),
      v.literal('group_expense'),
      v.literal('group_added'),
      v.literal('request_accepted'),
      // Someone edited an expense or payment you share. Amounts are the
      // edited entry's effect on you.
      v.literal('friend_entry_updated'),
      v.literal('group_expense_updated'),
      // A settle-up payment between two group members. `description` says
      // who paid whom from your side ("Priya paid you"), `amountCents` is
      // the amount.
      v.literal('group_payment'),
      // Someone reminded you that you owe them (`amountCents`).
      v.literal('reminder'),
      // Your payment was confirmed or rejected by whoever received it.
      v.literal('payment_confirmed'),
      v.literal('payment_rejected'),
      // Someone commented on a group expense (`description` is the comment).
      v.literal('comment'),
      // Someone joined your group through its invite link.
      v.literal('group_joined'),
    ),
    actorName: v.string(),
    description: v.optional(v.string()),
    // Your share of an expense, or the payment amount.
    amountCents: v.optional(v.number()),
    currency: v.optional(currency),
    friendId: v.optional(v.id('friends')),
    groupId: v.optional(v.id('groups')),
    groupName: v.optional(v.string()),
    read: v.boolean(),
  })
    .index('by_userId', ['userId'])
    .index('by_userId_and_read', ['userId', 'read']),

  groups: defineTable({
    userId: v.string(),
    name: v.string(),
    currency,
    // At most 20, so an array is fine. One of them is the owner.
    members: v.array(
      v.object({
        id: v.string(),
        name: v.string(),
        paidCents: v.number(),
        owedCents: v.number(),
        // Settle-up payments: what this member paid other members minus
        // what they were paid. Absent until their first payment.
        settledCents: v.optional(v.number()),
        // The Settlr user this member is, if linked.
        userId: v.optional(v.string()),
        // The days they were there (YYYY-MM-DD, both included), for trips
        // people join late or leave early. Either may be open.
        from: v.optional(v.string()),
        to: v.optional(v.string()),
      }),
    ),
    // The owner's member.
    meMemberId: v.string(),
    expenseCount: v.number(),
    totalCents: v.number(),
    byCategory: v.record(v.string(), v.number()),
    // 'YYYY-MM' -> cents.
    byMonth: v.record(v.string(), v.number()),
    lastExpenseAt: v.optional(v.number()),
    // Hidden from the active list (and dashboard totals) once settled up.
    archived: v.optional(v.boolean()),
    // Secret tokens for the join link and the read-only share page; absent
    // while the link is off.
    inviteToken: v.optional(v.string()),
    shareToken: v.optional(v.string()),
    // A spending budget for the whole group (a trip budget), in its currency.
    budgetCents: v.optional(v.number()),
    // A trip's first and last day (YYYY-MM-DD), both or neither (trips.ts).
    startDate: v.optional(v.string()),
    endDate: v.optional(v.string()),
    // The end-of-trip nudge went out; and the trip archived itself once
    // everyone was square (never again, if someone unarchives it).
    tripNudged: v.optional(v.boolean()),
    autoArchived: v.optional(v.boolean()),
  })
    .index('by_userId', ['userId'])
    .index('by_inviteToken', ['inviteToken'])
    .index('by_shareToken', ['shareToken'])
    .index('by_endDate', ['endDate']),

  // Linked (non-owner) members, so they can find the groups they're in.
  groupMembers: defineTable({
    groupId: v.id('groups'),
    userId: v.string(),
  })
    .index('by_userId', ['userId'])
    .index('by_groupId', ['groupId']),

  // A group member the owner added by email, waiting for that person to
  // accept (they then become that member). Matched by `emailKey`, so it
  // waits for them to sign up too. Deleted once answered, or when the
  // member is removed or linked another way.
  groupInvites: defineTable({
    groupId: v.id('groups'),
    memberId: v.string(),
    toEmail: v.string(),
    fromUserId: v.string(),
    fromName: v.string(),
  })
    .index('by_toEmail', ['toEmail'])
    .index('by_groupId', ['groupId']),

  groupExpenses: defineTable({
    groupId: v.id('groups'),
    description: v.string(),
    amountCents: v.number(),
    paidBy: v.string(),
    splitAmong: v.array(v.string()),
    category,
    customCategory: v.optional(customCategory),
    date: v.string(),
    receiptId: v.optional(v.id('receipts')),
    // Absent: split equally between `splitAmong`. Otherwise who owes what
    // (`splitAmong` is then everyone with a share).
    split: v.optional(groupSplit),
    original: v.optional(original),
    tags,
    recurringId: v.optional(v.id('recurring')),
    // How the payer paid it (cash, UPI, card).
    paymentMethod: v.optional(paymentMethod),
    // The payer's credit card it went on; only theirs to see and set.
    creditCardId: v.optional(v.id('creditCards')),
    // The payer's bank account (paid by UPI) and what it took off its
    // balance; only theirs too.
    bankAccountId: v.optional(v.id('bankAccounts')),
    bankCents: v.optional(v.number()),
  })
    .index('by_groupId_and_date', ['groupId', 'date'])
    // In the order they were recorded, for settled history (lib/settled.ts).
    .index('by_groupId', ['groupId'])
    .index('by_creditCardId_and_date', ['creditCardId', 'date'])
    .index('by_bankAccountId_and_date', ['bankAccountId', 'date'])
    .index('by_recurringId', ['recurringId'])
    .index('by_groupId_and_amountCents', ['groupId', 'amountCents'])
    // The list's category and "paid by" filters, newest first.
    .index('by_groupId_and_category_and_date', ['groupId', 'category', 'date'])
    .index('by_groupId_and_paidBy_and_date', ['groupId', 'paidBy', 'date'])
    .index('by_customCategory_id', ['customCategory.id'])
    .searchIndex('search_description', {
      searchField: 'description',
      filterFields: ['groupId', 'category', 'paidBy'],
    }),

  // A settle-up payment between two members of a group. It changes their
  // `settledCents`, not what anyone paid or owes for expenses, so group
  // spending totals and insights leave it out.
  groupPayments: defineTable({
    groupId: v.id('groups'),
    // Member ids: who handed the money over, and who got it.
    from: v.string(),
    to: v.string(),
    amountCents: v.number(),
    date: v.string(),
    // Who recorded it, and whether the recipient still has to confirm it
    // (only asked of a linked recipient who didn't record it themselves).
    recordedBy: v.optional(v.string()),
    unconfirmed: v.optional(v.boolean()),
    paymentMethod: v.optional(paymentMethod),
    // The payer's bank account (paid by UPI), like an expense's.
    bankAccountId: v.optional(v.id('bankAccounts')),
    bankCents: v.optional(v.number()),
  })
    .index('by_groupId_and_date', ['groupId', 'date'])
    .index('by_bankAccountId_and_date', ['bankAccountId', 'date'])
    // In the order they were recorded, for settled history (lib/settled.ts).
    .index('by_groupId', ['groupId']),

  // A receipt (an image or a PDF in Convex file storage) uploaded by
  // `userId`. It starts unattached; adding or editing an expense attaches
  // it, after which it belongs to that expense (and is deleted with it).
  // Unattached receipts are deleted a day after upload.
  receipts: defineTable({
    userId: v.string(),
    storageId: v.id('_storage'),
    fileName: v.string(),
    contentType: v.string(),
    size: v.number(),
    attached: v.boolean(),
  }).index('by_storageId', ['storageId']),

  // Your own categories, on top of the built-in ones (see categories.ts).
  categories: defineTable({
    userId: v.string(),
    name: v.string(),
    // A Lucide icon name and a label hue (CATEGORY_ICONS, CATEGORY_HUES).
    icon: v.string(),
    hue: v.string(),
  }).index('by_userId', ['userId']),

  // Your credit cards (creditCards.ts). Expenses you paid with one point at
  // it (`creditCardId`), so each card adds up its next bill: everything
  // dated after the last statement day up to the next one.
  creditCards: defineTable({
    userId: v.string(),
    name: v.string(),
    // The last four digits, if given.
    last4: v.optional(v.string()),
    // The day of the month the bill is generated, and the day it's due
    // (1-31; a short month uses its last day).
    statementDay: v.number(),
    dueDay: v.number(),
    currency,
    limitCents: v.optional(v.number()),
  }).index('by_userId', ['userId']),

  // Your bank accounts (banks.ts). What you pay by UPI from one points at it
  // (`bankAccountId`) and has come off `balanceCents` already (`bankCents`);
  // below zero is overdrawn. The currency never changes.
  bankAccounts: defineTable({
    userId: v.string(),
    name: v.string(),
    last4: v.optional(v.string()),
    currency,
    balanceCents: v.number(),
  }).index('by_userId', ['userId']),

  // What you own (assets.ts): `valueCents` is what it was worth on
  // `valuedOn`, the latest of its `assetValues`. With a `ratePercent` it
  // moves on from there by itself, worked out when it's read.
  assets: defineTable({
    userId: v.string(),
    name: v.string(),
    kind: assetKind,
    currency,
    valueCents: v.number(),
    valuedOn: v.string(),
    // Counted in units (shares, grams): `valueCents` is then units × price.
    // The price is in whole money, since a fund's has four decimals.
    units: v.optional(v.number()),
    unitPrice: v.optional(v.number()),
    // What you've put in, for the gain, and when you got it.
    investedCents: v.optional(v.number()),
    boughtOn: v.optional(v.string()),
    // Percent a year (a deposit's interest, or below zero for a car), until
    // `maturesOn` if it ends.
    ratePercent: v.optional(v.number()),
    maturesOn: v.optional(v.string()),
    // Who holds it: a broker, a bank, a locker.
    heldAt: v.optional(v.string()),
    note: v.optional(v.string()),
    // Sold: out of the totals, kept for what it made.
    sold: v.optional(v.object({ date: v.string(), amountCents: v.number() })),
  }).index('by_userId', ['userId']),

  // What an asset was worth, for its history and the chart: one a month, the
  // last one set in it. `bought` is what it cost on the day you got it,
  // which editing either one moves.
  assetValues: defineTable({
    userId: v.string(),
    assetId: v.id('assets'),
    month: v.string(),
    date: v.string(),
    valueCents: v.number(),
    bought: v.optional(v.boolean()),
  }).index('by_assetId_and_month', ['assetId', 'month']),

  // People you pay for (Settlr Pro, see family.ts). Their expenses are
  // personal expenses with `familyMemberId`: yours, tagged, never split.
  familyMembers: defineTable({
    userId: v.string(),
    name: v.string(),
    relation: familyRelation,
  }).index('by_userId', ['userId']),

  // Monthly budget for your personal spending, one per currency. It applies
  // to every month.
  budgets: defineTable({
    userId: v.string(),
    currency,
    amountCents: v.number(),
    // Optional limits per category (category -> cents) within the budget.
    byCategory: v.optional(v.record(v.string(), v.number())),
  }).index('by_userId_and_currency', ['userId', 'currency']),

  personalExpenses: defineTable({
    userId: v.string(),
    description: v.string(),
    amountCents: v.number(),
    currency,
    category,
    customCategory: v.optional(customCategory),
    date: v.string(),
    receiptId: v.optional(v.id('receipts')),
    tags,
    recurringId: v.optional(v.id('recurring')),
    // Who it was for, if not you (family.ts).
    familyMemberId: v.optional(v.id('familyMembers')),
    paymentMethod: v.optional(paymentMethod),
    // The credit card it was paid with (paymentMethod 'card').
    creditCardId: v.optional(v.id('creditCards')),
    // The bank account it came from (paymentMethod 'upi') and what it took
    // off its balance, in the bank's currency.
    bankAccountId: v.optional(v.id('bankAccounts')),
    bankCents: v.optional(v.number()),
  })
    .index('by_userId_and_date', ['userId', 'date'])
    .index('by_customCategory_id', ['customCategory.id'])
    .index('by_familyMemberId_and_date', ['familyMemberId', 'date'])
    .index('by_creditCardId_and_date', ['creditCardId', 'date'])
    .index('by_bankAccountId_and_date', ['bankAccountId', 'date'])
    .index('by_recurringId', ['recurringId'])
    .searchIndex('search_description', {
      searchField: 'description',
      filterFields: ['userId'],
    }),

  // Per-user settings that other people (or the server) need, unlike the
  // browser-only preferences: UPI id, the weekly digest, the email inbox.
  profiles: defineTable({
    userId: v.string(),
    name: v.string(),
    email: v.string(),
    upiId: v.optional(v.string()),
    weeklyDigest: v.optional(v.boolean()),
    // Forwarding address token: <inboxToken>@INBOUND_EMAIL_DOMAIN.
    inboxToken: v.optional(v.string()),
  })
    .index('by_userId', ['userId'])
    .index('by_inboxToken', ['inboxToken'])
    .index('by_weeklyDigest', ['weeklyDigest']),

  // What happened in a group, newest last: expenses added, edited and
  // deleted, payments, members joining. Written in the same mutation.
  activity: defineTable({
    groupId: v.id('groups'),
    actorName: v.string(),
    kind: v.union(
      v.literal('expense_added'),
      v.literal('expense_updated'),
      v.literal('expense_deleted'),
      v.literal('expense_restored'),
      v.literal('payment_added'),
      v.literal('payment_deleted'),
      v.literal('payment_confirmed'),
      v.literal('member_joined'),
      v.literal('comment'),
      v.literal('group_updated'),
    ),
    description: v.string(),
    amountCents: v.optional(v.number()),
    expenseId: v.optional(v.id('groupExpenses')),
  }).index('by_groupId', ['groupId']),

  // Comments on a group expense, oldest first.
  comments: defineTable({
    groupId: v.id('groups'),
    expenseId: v.id('groupExpenses'),
    userId: v.string(),
    name: v.string(),
    body: v.string(),
  }).index('by_expenseId', ['expenseId']),

  // Deleted expenses, kept for 30 days so they can be restored (the toast's
  // Undo, or the Trash page). Their receipts stay until the row is purged.
  trash: defineTable({
    // Who deleted it. For a group expense, the group's owner can restore it
    // too (`groupId`), and only the owner can delete it for good.
    userId: v.string(),
    deletedByName: v.optional(v.string()),
    groupId: v.optional(v.id('groups')),
    description: v.string(),
    amountCents: v.number(),
    currency,
    where: v.optional(v.string()),
    item: v.union(
      v.object({
        kind: v.literal('personal'),
        expense: v.object({
          description: v.string(),
          amountCents: v.number(),
          currency,
          category,
          customCategory: v.optional(customCategory),
          date: v.string(),
          receiptId: v.optional(v.id('receipts')),
          tags,
          recurringId: v.optional(v.id('recurring')),
          familyMemberId: v.optional(v.id('familyMembers')),
          paymentMethod: v.optional(paymentMethod),
          creditCardId: v.optional(v.id('creditCards')),
          bankAccountId: v.optional(v.id('bankAccounts')),
          bankCents: v.optional(v.number()),
        }),
      }),
      v.object({
        kind: v.literal('group'),
        groupId: v.id('groups'),
        expense: v.object({
          description: v.string(),
          amountCents: v.number(),
          paidBy: v.string(),
          splitAmong: v.array(v.string()),
          category,
          customCategory: v.optional(customCategory),
          date: v.string(),
          receiptId: v.optional(v.id('receipts')),
          split: v.optional(groupSplit),
          original: v.optional(original),
          tags,
          recurringId: v.optional(v.id('recurring')),
          paymentMethod: v.optional(paymentMethod),
          creditCardId: v.optional(v.id('creditCards')),
          bankAccountId: v.optional(v.id('bankAccounts')),
          bankCents: v.optional(v.number()),
        }),
      }),
      v.object({
        kind: v.literal('friend'),
        friendId: v.id('friends'),
        expense: v.object({
          description: v.string(),
          amountCents: v.number(),
          currency,
          category,
          customCategory: v.optional(customCategory),
          paidBy: v.union(v.literal('me'), v.literal('friend')),
          split: v.union(v.literal('equal'), v.literal('full'), v.literal('exact')),
          owedCents: v.optional(v.number()),
          date: v.string(),
          receiptId: v.optional(v.id('receipts')),
          tags,
          recurringId: v.optional(v.id('recurring')),
          paymentMethod: v.optional(paymentMethod),
          creditCardId: v.optional(v.id('creditCards')),
          bankAccountId: v.optional(v.id('bankAccounts')),
          bankCents: v.optional(v.number()),
        }),
        // Paid by a linked friend from their bank: restoring takes it off
        // their balance again.
        theirBank: v.optional(
          v.object({ bankAccountId: v.id('bankAccounts'), bankCents: v.number() }),
        ),
      }),
    ),
  })
    .index('by_userId', ['userId'])
    .index('by_groupId', ['groupId']),

  // Expenses that repeat (rent, subscriptions). A daily cron adds each one
  // on `nextDate` as `userId`, then moves `nextDate` on.
  recurring: defineTable({
    userId: v.string(),
    userName: v.string(),
    kind: v.union(v.literal('personal'), v.literal('friend'), v.literal('group')),
    friendId: v.optional(v.id('friends')),
    groupId: v.optional(v.id('groups')),
    description: v.string(),
    amountCents: v.number(),
    currency,
    category,
    customCategory: v.optional(customCategory),
    // Friend: 'me' | 'friend'. Group: a member id.
    paidBy: v.optional(v.string()),
    split: v.optional(v.union(v.literal('equal'), v.literal('full'))),
    splitAmong: v.optional(v.array(v.string())),
    // Personal: who it's for, if not you.
    familyMemberId: v.optional(v.id('familyMembers')),
    paymentMethod: v.optional(paymentMethod),
    // Your bank account each one comes from, when you pay it by UPI.
    bankAccountId: v.optional(v.id('bankAccounts')),
    frequency,
    // The day of the month it was set up on, so a 31st survives February.
    anchorDay: v.number(),
    nextDate: v.string(),
    paused: v.boolean(),
  })
    .index('by_customCategory_id', ['customCategory.id'])
    .index('by_userId', ['userId'])
    .index('by_familyMemberId', ['familyMemberId'])
    .index('by_paused_and_nextDate', ['paused', 'nextDate']),

  // Saved assistant conversations.
  assistantChats: defineTable({
    userId: v.string(),
    title: v.string(),
    updatedAt: v.number(),
  }).index('by_userId_and_updatedAt', ['userId', 'updatedAt']),

  assistantMessages: defineTable({
    chatId: v.id('assistantChats'),
    role: v.union(v.literal('user'), v.literal('assistant')),
    content: v.string(),
    memo: v.optional(v.string()),
    // The cards shown under an assistant reply (ChatEvent[] as JSON).
    events: v.optional(v.string()),
  }).index('by_chatId', ['chatId']),

  // Emails forwarded to your inbox address, read into draft expenses for
  // you to add or dismiss.
  inboxItems: defineTable({
    userId: v.string(),
    from: v.string(),
    subject: v.string(),
    snippet: v.string(),
    status: v.union(v.literal('new'), v.literal('added'), v.literal('dismissed')),
    draft: v.optional(
      v.object({
        description: v.string(),
        amountCents: v.optional(v.number()),
        currency: v.optional(currency),
        category: v.optional(category),
        date: v.optional(v.string()),
      }),
    ),
  }).index('by_userId_and_status', ['userId', 'status']),

  // Settlr Pro (billing.ts). A Dodo Payments customer per user, made before
  // their first checkout so webhooks can be matched to the account.
  billingCustomers: defineTable({
    userId: v.string(),
    customerId: v.string(),
  })
    .index('by_userId', ['userId'])
    .index('by_customerId', ['customerId']),

  // Their subscriptions, as the latest signed webhook left them. `access`
  // is what makes someone Pro (lib/plan.ts); it's worked out when a webhook
  // lands, and a cancelled one that's paid up to `periodEnd` keeps it until
  // a scheduled `billing.expire` then.
  subscriptions: defineTable({
    userId: v.string(),
    subscriptionId: v.string(),
    customerId: v.string(),
    productId: v.string(),
    interval: v.union(v.literal('month'), v.literal('year')),
    status: v.string(),
    cancelAtPeriodEnd: v.boolean(),
    periodEnd: v.number(),
    access: v.boolean(),
    // The webhook's timestamp, so an older one arriving late is ignored.
    eventAt: v.number(),
  })
    .index('by_userId', ['userId'])
    .index('by_subscriptionId', ['subscriptionId']),

  // Webhook ids already handled (Dodo retries), cleared after 30 days.
  webhookEvents: defineTable({
    webhookId: v.string(),
  }).index('by_webhookId', ['webhookId']),

  // A pay link (payLinks.ts): what one person owes `userId`, behind an
  // unguessable token, for people who may not be on Settlr. Either a group
  // member (`groupId`, `memberId`) or a friend in one currency (`friendId`,
  // `currency`). The amount is worked out live when the link is opened.
  payLinks: defineTable({
    token: v.string(),
    userId: v.string(),
    // The name the person owed goes by on the link.
    name: v.string(),
    groupId: v.optional(v.id('groups')),
    memberId: v.optional(v.string()),
    friendId: v.optional(v.id('friends')),
    currency: v.optional(currency),
    // The payment the last "I've paid" recorded, so it isn't sent twice
    // while it waits to be confirmed.
    groupPaymentId: v.optional(v.id('groupPayments')),
    friendEntryId: v.optional(v.id('friendEntries')),
  })
    .index('by_token', ['token'])
    .index('by_groupId_and_memberId', ['groupId', 'memberId'])
    .index('by_friendId_and_currency', ['friendId', 'currency']),

  // A group bill whose items the people at the table claim themselves
  // (bills.ts), behind an unguessable token. Saved, it becomes a group
  // expense split by item (`expenseId`).
  bills: defineTable({
    token: v.string(),
    groupId: v.id('groups'),
    createdBy: v.string(),
    description: v.string(),
    // A member id.
    paidBy: v.string(),
    category,
    date: v.string(),
    // At most MAX_ITEMS. `memberIds`: who has claimed the item so far.
    items: v.array(
      v.object({ name: v.string(), amountCents: v.number(), memberIds: v.array(v.string()) }),
    ),
    // Tax, tip or service (negative for a discount), spread by what each had.
    extraCents: v.number(),
    expenseId: v.optional(v.id('groupExpenses')),
  })
    .index('by_token', ['token'])
    // Open bills have no expenseId.
    .index('by_groupId_and_expenseId', ['groupId', 'expenseId']),

  // What you usually do with an expense (habits.ts): per description and
  // where you added it ('personal', 'friend:<id>', 'group:<id>'), the
  // category and split you picked last time, for the expense form to offer.
  habits: defineTable({
    userId: v.string(),
    target: v.string(),
    // The description, trimmed and lowercased.
    key: v.string(),
    description: v.string(),
    category,
    // One of your own categories; looked up when offered, so a renamed or
    // deleted one is never stale.
    customCategoryId: v.optional(v.id('categories')),
    // Friend: 'me' or 'friend'. Group: a member id.
    paidBy: v.optional(v.string()),
    // Friend: how it was split.
    split: v.optional(v.union(v.literal('equal'), v.literal('full'))),
    // Group: who an equal split was between.
    splitAmong: v.optional(v.array(v.string())),
    count: v.number(),
    lastUsedAt: v.number(),
  })
    .index('by_userId_and_target_and_key', ['userId', 'target', 'key'])
    .searchIndex('search_description', {
      searchField: 'description',
      filterFields: ['userId'],
    }),

  // Caps on things that cost money or reach other people's inboxes (see
  // usage.ts): how often `key` ("ai:<userId>", "signin:<email>", ...) was
  // used in the window that started at `windowStart`. One row per key.
  usage: defineTable({
    key: v.string(),
    windowStart: v.number(),
    count: v.number(),
  })
    .index('by_key', ['key'])
    // For clearing out windows that have ended (retention.ts).
    .index('by_windowStart', ['windowStart']),
})
