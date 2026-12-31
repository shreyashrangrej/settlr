import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker'
import { api } from '@settlr/backend/convex/_generated/api'
import type { Id } from '@settlr/backend/convex/_generated/dataModel'
import { addFriendExpense, addGroupExpense, addPersonalExpense } from '@settlr/backend/optimistic'
import { CATEGORIES, CURRENCIES, MAX_AMOUNT_CENTS, type Category, type Currency, type CustomCategory } from '@settlr/shared/schemas'
import { hasStayDates, presentOn } from '@settlr/shared/trip'
import { useConvex, useMutation, useQuery } from 'convex/react'
import { useLocalSearchParams, useRouter, type Href } from 'expo-router'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { AmountBox, PercentBox } from '@/components/amount-box'
import { useBankChoice } from '@/components/bank-choice'
import { Button } from '@/components/button'
import { CategoriesSheet } from '@/components/categories-sheet'
import { Checkbox, Chip, Segmented, StepButton } from '@/components/controls'
import { ItemsSheet, PaidInSheet, RepeatSheet, TagsSheet } from '@/components/expense-sheets'
import { Icons } from '@/components/icons'
import { ripple } from '@/components/ripple'
import { Keypad } from '@/components/keypad'
import { confirm, Sheet, SheetPage, SheetTitle, toast } from '@/components/overlay'
import { pitchPro, UpgradeButton, usePlan } from '@/components/pro'
import { ReceiptSheet, type Scanned } from '@/components/receipt-sheet'
import { TopBar } from '@/components/screen'
import { Row } from '@/components/surfaces'
import { Label, Sub, Text, TextInput } from '@/components/text'
import { Avatar, Badge, CategoryTile, GroupTile, Tile } from '@/components/tiles'
import { errorText } from '@/lib/actions'
import { balanceText, bankLabel, paidWith } from '@/lib/banks'
import { cardDays, cardLabel, cardToSend } from '@/lib/cards'
import { categoryLook, guessCategory } from '@/lib/category'
import { isCurrent } from '@/lib/convex'
import {
  converted,
  effectFor,
  friendArgs,
  friendEffect,
  friendOwed,
  friendSplitProblem,
  groupArgs,
  groupOwed,
  groupSplitLabel,
  groupSplitProblem,
  itemsTotal,
  seedInputs,
  splitFromSaved,
  type FriendSplit,
  type GroupMode,
  type GroupSplit,
  type PaidIn,
} from '@/lib/expense-form'
import { addDays, currencySymbol, dateChip, firstName, localIsoDate, money, shortDate, signedMoney } from '@/lib/format'
import { PAYMENT_METHODS, methodName, methodToSend, type PaymentMethod } from '@/lib/payment-method'
import { thud } from '@/lib/haptics'
import { amountCents, centsToAmount, displayAmount, isSum, pressKey, type Key } from '@/lib/keypad'
import { setPrefs, usePrefs, type Target } from '@/lib/prefs'
import type { Receipt } from '@/lib/receipt-file'
import { giveBack, takeBack } from '@/lib/refused'
import { REPEAT_LABELS, repeatProblem, repeatSplit, type Repeat } from '@/lib/repeat'
import { habitTarget, nightsShares, startingSplit } from '@/lib/trip'
import { fonts, useColors } from '@/theme'

type Params = {
  /** Where to add it (from a group's or friend's page). */
  kind?: 'personal' | 'friend' | 'group'
  id?: string
  /** Editing: the expense's id, and its group or friend. */
  edit?: string
  parent?: string
  date?: string
  /** Personal: the family member it's for (from their page). */
  for?: string
  /** Personal: the credit card it was paid with (from the card's page). */
  card?: string
  /** Personal: the bank account it was paid from (from the account's page). */
  bank?: string
  /** Opens the receipt sheet first (Replace, from the receipt viewer). */
  receipt?: string
  /** Starts as a repeating expense (from Recurring). */
  repeat?: string
  /** Editing what a recurring expense adds from its next date on: its id, with `kind` and `parent`. */
  recurring?: string
  /** The server refused what was added: open with it again (lib/refused.ts). */
  refused?: string
}

/** A new expense that isn't saved by then gets a word about it. */
const SLOW_SAVE_MS = 5000

/** Add (or edit) an expense: amount first on a big keypad, everything else a chip. */
export default function AddExpenseScreen() {
  return (
    <SheetPage>
      <AddExpenseScreenForm />
    </SheetPage>
  )
}

function AddExpenseScreenForm() {
  const colors = useColors()
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const prefs = usePrefs()
  const params = useLocalSearchParams<Params>()
  const { height: screen } = useWindowDimensions()
  const today = localIsoDate()
  const editingRepeat = Boolean(params.recurring)
  const editing = Boolean(params.edit) || editingRepeat
  const [refused] = useState(() => (params.refused ? takeBack() : null))
  const typedBefore = refused?.typed

  const groups = useQuery(api.groups.list)
  const friends = useQuery(api.friends.list)

  const initialTarget: Target =
    typedBefore?.target ??
    (params.kind === 'group' && (params.id || params.parent)
      ? { kind: 'group', id: (params.id && !editing ? params.id : params.parent)! }
      : params.kind === 'friend' && (params.id || params.parent)
        ? { kind: 'friend', id: (params.id && !editing ? params.id : params.parent)! }
        : params.kind === 'personal'
          ? { kind: 'personal' }
          : prefs.lastTarget)
  const [target, setTarget] = useState<Target>(initialTarget)

  // A remembered group or friend that's gone falls back to Personal. Not
  // for an expense that was refused because of it: pressing Add again would
  // put it somewhere you didn't choose.
  const gone =
    !editing &&
    ((target.kind === 'group' && groups !== undefined && !groups.some((g) => g.id === target.id && !g.archived)) ||
      (target.kind === 'friend' && friends !== undefined && !friends.some((f) => f.id === target.id)))
  useEffect(() => {
    if (gone && !typedBefore) setTarget({ kind: 'personal' })
  }, [gone, typedBefore])

  const group = useQuery(api.groups.get, target.kind === 'group' ? { groupId: target.id } : 'skip')
  const friend = useQuery(api.friends.get, target.kind === 'friend' ? { friendId: target.id } : 'skip')

  const [amount, setAmount] = useState(typedBefore?.amount ?? '')
  const [description, setDescription] = useState(typedBefore?.description ?? '')
  const [category, setCategory] = useState<Category>(typedBefore?.category ?? 'other')
  // One of your own categories (or, editing, whoever's the expense has).
  const [customCategory, setCustomCategory] = useState<CustomCategory | null>(typedBefore?.customCategory ?? null)
  const ownCategories = useQuery(api.categories.list)
  const [categoryPicked, setCategoryPicked] = useState(Boolean(typedBefore))
  const [date, setDate] = useState(typedBefore?.date ?? today)
  const [currency, setCurrency] = useState<Currency>(typedBefore?.currency ?? prefs.currency)
  const [groupSplit, setGroupSplit] = useState<GroupSplit | null>(typedBefore?.groupSplit ?? null)
  // Picked by hand: the split stops following the date (who was there).
  const [splitTouched, setSplitTouched] = useState(Boolean(typedBefore))
  const [friendSplit, setFriendSplit] = useState<FriendSplit>(
    typedBefore?.friendSplit ?? { paidBy: 'me', split: 'equal', owedCents: 0 },
  )
  const [sheet, setSheet] = useState<
    'where' | 'split' | 'items' | 'category' | 'categories' | 'currency' | 'paidIn' | 'for' | 'method' | 'receipt' | 'repeat' | 'tags' | null
  >(params.receipt ? 'receipt' : null)
  const { pro } = usePlan()
  const [tags, setTags] = useState<Array<string>>(typedBefore?.tags ?? [])
  const [receipt, setReceipt] = useState<Receipt | null>(typedBefore?.receipt ?? null)
  const [repeat, setRepeat] = useState<Repeat>(params.repeat ? 'monthly' : 'never')
  // A group expense paid in another currency; its amount follows from it.
  const [paidIn, setPaidIn] = useState<PaidIn | null>(typedBefore?.paidIn ?? null)
  // Cash, UPI or card; null when not noted.
  const presetCard = !editing && params.card ? params.card : null
  const presetBank = !editing && params.bank ? params.bank : null
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | null>(
    typedBefore?.paymentMethod ?? (presetCard ? 'card' : presetBank ? 'upi' : null),
  )
  // Which of your credit cards, when you paid by card (its bill adds it up).
  const cards = useQuery(api.creditCards.mine)
  const [cardId, setCardId] = useState<string | null>(typedBefore?.cardId ?? presetCard)
  // From a card's page: the expense starts in the card's currency.
  const cardPreset = useRef(false)
  useEffect(() => {
    if (cardPreset.current || !presetCard || !cards) return
    cardPreset.current = true
    const card = cards.find((c) => c.id === presetCard)
    if (card) setCurrency(card.currency)
    else setCardId(null)
  }, [cards, presetCard])
  // Personal: who it was for, if not you (a family member, Settlr Pro).
  const family = useQuery(api.family.list)
  const [forMember, setForMember] = useState<{ id: string; name: string } | null>(typedBefore?.forMember ?? null)
  const [forLoaded, setForLoaded] = useState(Boolean(typedBefore))
  useEffect(() => {
    if (forLoaded || editing || !family) return
    const preset = params.for ? family.find((m) => m.id === params.for) : undefined
    if (preset) setForMember({ id: preset.id, name: preset.name })
    setForLoaded(true)
  }, [editing, family, forLoaded, params.for])
  const [pending, setPending] = useState(false)
  // Settles once this sheet has slid away and is gone.
  const [left] = useState(() => {
    let settle = () => {}
    const promise = new Promise<void>((resolve) => (settle = resolve))
    return { promise, settle }
  })
  useEffect(() => left.settle, [left])
  const [error, setError] = useState<string | null>(refused?.reason ?? null)

  const byItem = target.kind === 'group' && groupSplit?.mode === 'items'
  const foreign = target.kind === 'group' && !byItem ? paidIn : null
  // A bill's lines, or what was paid in another currency, say the amount;
  // otherwise it's what's on the keypad.
  const cents = byItem
    ? Math.max(0, itemsTotal(groupSplit.items ?? [], groupSplit.extraCents ?? 0))
    : foreign
      ? converted(foreign)
      : amountCents(amount)
  const fixedAmount = byItem || foreign !== null
  const order = useMemo(() => group?.members.map((m) => m.id) ?? [], [group])
  const meId = group?.meMemberId ?? ''

  // A group's split starts as everyone, equally, paid by you.
  useEffect(() => {
    if (!group) return
    setGroupSplit((current) =>
      current && current.included.every((id) => order.includes(id)) && order.includes(current.payer)
        ? current
        : startingSplit(group.members, group.meMemberId, date),
    )
    // Only when the group changes: the date has its own effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [group, order])

  // On a trip where people came and went, a new expense is split between
  // whoever was there on its date, until the split is picked by hand.
  const stays = Boolean(group && !editing && hasStayDates(group.members))
  useEffect(() => {
    if (!group || !stays || splitTouched) return
    setGroupSplit((current) => (current ? { ...current, mode: 'equal', inputs: {}, included: presentOn(group.members, date) } : current))
  }, [date, group, splitTouched, stays])

  // "Remembers what you usually do": past descriptions like the one typed.
  const [typed, setTyped] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setTyped(description.trim()), 200)
    return () => clearTimeout(timer)
  }, [description])
  const suggestions = useQuery(
    api.habits.suggest,
    !editing && typed.length >= 2 ? { target: habitTarget(target), q: typed } : 'skip',
  )
  const offered = (suggestions ?? []).filter((h) => h.description.toLowerCase() !== description.trim().toLowerCase())
  function pickHabit(habit: NonNullable<typeof suggestions>[number]) {
    setDescription(habit.description)
    setCategory(habit.category)
    setCustomCategory(habit.customCategory)
    setCategoryPicked(true)
    if (!habit.here) return
    if (target.kind === 'friend') {
      const paidBy = habit.paidBy === 'me' || habit.paidBy === 'friend' ? habit.paidBy : null
      setFriendSplit((s) => ({ ...s, ...(paidBy ? { paidBy } : {}), ...(habit.split ? { split: habit.split } : {}) }))
    }
    if (target.kind === 'group') {
      const among = habit.splitAmong?.filter((id) => order.includes(id))
      setGroupSplit((current) =>
        current
          ? {
              ...current,
              ...(habit.paidBy && order.includes(habit.paidBy) ? { payer: habit.paidBy } : {}),
              ...(among?.length ? { mode: 'equal' as const, inputs: {}, included: among } : {}),
            }
          : current,
      )
      setSplitTouched(true)
    }
  }

  // The currency follows the group; a friend starts on their open balance's.
  useEffect(() => {
    if (group) setCurrency(group.currency)
  }, [group])
  useEffect(() => {
    if (!friend || editing || typedBefore) return
    const open = Object.entries(friend.balances).find(([, c]) => c !== 0)
    if (open) setCurrency(open[0] as Currency)
  }, [editing, friend, typedBefore])

  // The description suggests a category until one is picked by hand.
  useEffect(() => {
    if (categoryPicked) return
    setCategory(guessCategory(description) ?? 'other')
  }, [categoryPicked, description])

  const existing = useEditing(params, editing)
  const [loaded, setLoaded] = useState(false)
  // A repeat's next date as it was when opened: the daily job can move it on.
  const [openedDate, setOpenedDate] = useState<string | null>(null)
  useEffect(() => {
    if (!existing || loaded) return
    if (existing.kind === 'group' && !group) return
    setAmount(centsToAmount(existing.amountCents))
    setDescription(existing.description)
    setCategory(existing.category)
    setCustomCategory(existing.customCategory ?? null)
    setCategoryPicked(true)
    setDate(existing.date)
    setCurrency(existing.currency ?? group?.currency ?? prefs.currency)
    if (existing.kind === 'group' && group) {
      setGroupSplit(existing.repeats ? repeatSplit(existing.saved, order, group.meMemberId) : splitFromSaved(existing.saved, order))
    }
    if (existing.repeats) {
      setRepeat(existing.repeats)
      setOpenedDate(existing.date)
    }
    if (existing.kind === 'friend') setFriendSplit(existing.split)
    if (existing.kind === 'personal') setForMember(existing.familyMember ?? null)
    setPaymentMethod(existing.paymentMethod ?? null)
    setCardId(existing.creditCardId ?? null)
    setBankId(existing.bankAccountId ?? null)
    setTags(existing.tags)
    if (existing.kind === 'group') setPaidIn(existing.original)
    if (existing.receiptId) setReceipt({ id: existing.receiptId, name: null, fresh: false, image: true })
    setLoaded(true)
  }, [existing, group, loaded, order, prefs.currency])

  // New expenses are in the lists behind the sheet at once.
  const convex = useConvex()
  const addPersonal = useMutation(api.personal.add).withOptimisticUpdate(addPersonalExpense)
  const updatePersonal = useMutation(api.personal.update)
  const addFriend = useMutation(api.friends.addExpense).withOptimisticUpdate(addFriendExpense)
  const updateFriend = useMutation(api.friends.updateExpense)
  const addGroup = useMutation(api.groups.addExpense).withOptimisticUpdate(addGroupExpense)
  const updateGroup = useMutation(api.groups.updateExpense)
  const createRecurring = useMutation(api.recurring.create)
  const updateRecurring = useMutation(api.recurring.update)
  const removeRecurring = useMutation(api.recurring.remove)

  // Only whoever paid can put an expense on their card.
  const youPaid =
    target.kind === 'personal' ||
    (target.kind === 'friend' ? friendSplit.paidBy === 'me' : Boolean(groupSplit && meId && groupSplit.payer === meId))
  // Or from their bank account, by UPI: its balance goes down.
  const {
    all: allBanks,
    banks,
    bank: shownBank,
    bankId,
    setBankId,
    ...bankChoice
  } = useBankChoice(typedBefore?.bankId ?? presetBank, {
    method: paymentMethod,
    youPaid,
    // What it was really paid in: in another currency than the group's, either's.
    currencies: foreign ? [currency, foreign.currency] : [currency],
  })
  // From an account's page: the expense starts in the account's currency.
  const bankPreset = useRef(false)
  useEffect(() => {
    if (bankPreset.current || !presetBank || !allBanks) return
    bankPreset.current = true
    const bank = allBanks.find((b) => b.id === presetBank)
    if (bank) setCurrency(bank.currency)
  }, [allBanks, presetBank])
  const pickedCard = cardId ? (cards?.find((c) => c.id === cardId) ?? null) : null
  const shownCard = youPaid && paymentMethod === 'card' ? pickedCard : null

  const targetName =
    target.kind === 'personal'
      ? 'Personal'
      : target.kind === 'group'
        ? (group?.name ?? groups?.find((g) => g.id === target.id)?.name ?? 'Group')
        : (friend?.name ?? friends?.find((f) => f.id === target.id)?.name ?? 'Friend')

  const problem =
    target.kind === 'group' && groupSplit
      ? groupSplitProblem(groupSplit, cents, order)
      : target.kind === 'friend'
        ? friendSplitProblem(friendSplit, cents)
        : null

  // The line under the amount: what this means for you.
  let shareLine = ''
  let shareColor: string = colors.muted
  if (cents > 0 && target.kind === 'group' && groupSplit && group) {
    const owed = groupOwed(groupSplit, cents, order)
    const effect = effectFor(meId, groupSplit.payer, cents, owed)
    if (groupSplit.mode === 'equal' && groupSplit.included.length > 0) {
      const each = Math.floor(cents / groupSplit.included.length)
      shareLine = `${money(each, currency)} each · ${groupSplit.included.length} people`
    }
    if (effect !== 0) {
      shareLine = `${shareLine ? `${shareLine} · ` : ''}${effect > 0 ? 'you lend' : 'you borrow'} ${money(effect, currency)}`
      shareColor = effect > 0 ? colors.owed : colors.owe
    }
  } else if (cents > 0 && target.kind === 'friend' && friend) {
    const effect = friendEffect(friendSplit, cents)
    const name = firstName(friend.name)
    shareLine = effect > 0 ? `${name} owes you ${money(effect, currency)}` : `You owe ${name} ${money(effect, currency)}`
    shareColor = effect > 0 ? colors.owed : colors.owe
  } else if (target.kind === 'personal') {
    shareLine = forMember ? `For ${firstName(forMember.name)} · not split, counts toward your budget` : 'Just you · counts toward your budget'
  }

  const splitChip =
    target.kind === 'group' && groupSplit
      ? groupSplitLabel(groupSplit, cents, order)
      : target.kind === 'friend'
        ? { equal: 'Split equally', full: 'Owed in full', exact: 'Exact amount' }[friendSplit.split]
        : ''
  const payerName =
    target.kind === 'group' && groupSplit
      ? groupSplit.payer === meId
        ? 'you'
        : firstName(group?.members.find((m) => m.id === groupSplit.payer)?.name ?? '')
      : friendSplit.paidBy === 'me'
        ? 'you'
        : firstName(friend?.name ?? '')

  function pickDate() {
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: new Date(`${date}T12:00:00`),
        mode: 'date',
        onChange: (event, value) => {
          if (event.type === 'set' && value) setDate(localIsoDate(value))
        },
      })
    } else {
      setShowIosDate((v) => !v)
    }
  }
  const [showIosDate, setShowIosDate] = useState(false)

  // Sent once, however often Add is pressed: the sheet takes a moment to go.
  const sent = useRef(false)

  async function submit() {
    if (sent.current) return
    setError(null)
    const desc = description.trim()
    if (editingRepeat && !loaded) {
      return setError(
        target.kind === 'group' && group === null
          ? 'This group is gone, or you’re no longer in it. You can still stop this.'
          : 'Still loading. Try again in a moment.',
      )
    }
    if (cents <= 0) return setError(isSum(amount) && !fixedAmount ? 'That sum doesn’t work out.' : 'Type an amount first.')
    if (cents > MAX_AMOUNT_CENTS) return setError('Amounts can be at most 1,000,000.00.')
    if (!desc) return setError('Say what it was for.')
    if (gone) return setError(`You can’t add to this ${target.kind} any more. Pick another place for it.`)
    if (problem) return setError(problem)
    if (repeat !== 'never') {
      const cant = repeatProblem(
        target.kind === 'friend'
          ? { kind: 'friend', split: friendSplit.split }
          : target.kind === 'group'
            ? { kind: 'group', mode: groupSplit?.mode ?? 'equal', foreign: foreign !== null }
            : { kind: 'personal' },
      )
      if (cant) return setError(cant)
    }
    // Without these, nothing would be sent and it would still say "added".
    if (target.kind === 'group' && !groupSplit) return setError('Still loading the group. Try again in a moment.')
    if (editing && !existing) return setError('This expense isn’t there any more. It may have been deleted.')
    const common = { description: desc, amountCents: cents, category, date }
    // An edit saves these only once the expense has loaded (else they're kept).
    const extras = { tags: editing && !loaded ? undefined : tags }
    const receiptId = (receipt?.id ?? null) as Id<'receipts'> | null
    // Until it has loaded, the receipt here isn't known to be the expense's.
    const editedReceiptId = loaded ? receiptId : ((existing?.receiptId ?? null) as Id<'receipts'> | null)
    const original = !foreign ? undefined : { currency: foreign.currency, amountCents: foreign.amountCents, rate: foreign.rate }
    const customCategoryId = (customCategory?.id ?? null) as Id<'categories'> | null
    const familyMemberId = (forMember?.id ?? null) as Id<'familyMembers'> | null
    // An edit sends it only once the expense has loaded (else it's kept).
    const method = editing ? methodToSend(paymentMethod, loaded) : paymentMethod
    // A card that's been removed since it was picked goes as none.
    const creditCardId = cardToSend({
      youPaid,
      method: paymentMethod,
      cardId: cards && cardId && !pickedCard ? null : cardId,
      editing,
      loaded,
    }) as Id<'creditCards'> | null | undefined
    const bankAccountId = editing && !loaded ? undefined : bankChoice.bankAccountId
    async function save() {
      if (repeat !== 'never') {
        const fields = {
          description: desc,
          amountCents: cents,
          category,
          currency,
          customCategoryId,
          paymentMethod,
          bankAccountId,
          frequency: repeat,
          ...(target.kind === 'friend'
            ? { paidBy: friendSplit.paidBy, split: friendSplit.split === 'full' ? ('full' as const) : ('equal' as const) }
            : target.kind === 'group' && groupSplit
              ? { paidBy: groupSplit.payer, splitAmong: order.filter((id) => groupSplit.included.includes(id)) }
              : {}),
        }
        if (editingRepeat) {
          await updateRecurring({
            ...fields,
            recurringId: params.recurring as Id<'recurring'>,
            familyMemberId: target.kind === 'personal' ? familyMemberId : undefined,
            // Only when it's moved: sending the old date back could add it twice.
            nextDate: date === openedDate ? undefined : date,
          })
          return
        }
        await createRecurring({
          ...fields,
          kind: target.kind,
          startDate: date,
          friendId: target.kind === 'friend' ? (target.id as Id<'friends'>) : undefined,
          groupId: target.kind === 'group' ? (target.id as Id<'groups'>) : undefined,
          familyMemberId: target.kind === 'personal' ? (familyMemberId ?? undefined) : undefined,
        })
        return
      }
      if (target.kind === 'personal') {
        if (editing && existing?.kind === 'personal') {
          await updatePersonal({ expenseId: existing.id as Id<'personalExpenses'>, ...common, ...extras, customCategoryId, familyMemberId, currency, paymentMethod: method, creditCardId, bankAccountId, receiptId: editedReceiptId })
        } else {
          await addPersonal({ ...common, tags, customCategoryId, familyMemberId, currency, paymentMethod: method, creditCardId, bankAccountId, receiptId: receiptId ?? undefined })
        }
      } else if (target.kind === 'friend') {
        const args = friendArgs({ ...common, currency }, friendSplit)
        if (editing && existing?.kind === 'friend') {
          await updateFriend({ entryId: existing.id as Id<'friendEntries'>, ...args, ...extras, customCategoryId, paymentMethod: method, creditCardId, bankAccountId, receiptId: editedReceiptId })
        } else {
          await addFriend({ friendId: target.id as Id<'friends'>, ...args, tags, customCategoryId, paymentMethod: method, creditCardId, bankAccountId, receiptId: receiptId ?? undefined })
        }
      } else if (groupSplit) {
        const args = groupArgs(common, groupSplit, order)
        if (editing && existing?.kind === 'group') {
          await updateGroup({ expenseId: existing.id as Id<'groupExpenses'>, ...args, ...extras, original: loaded ? (original ?? null) : undefined, customCategoryId, paymentMethod: method, creditCardId, bankAccountId, receiptId: editedReceiptId })
        } else {
          await addGroup({ groupId: target.id as Id<'groups'>, ...args, tags, original, customCategoryId, paymentMethod: method, creditCardId, bankAccountId, receiptId: receiptId ?? undefined })
        }
      }
    }
    function done() {
      thud()
      if (!editing) setPrefs({ lastTarget: target })
      const where = target.kind === 'personal' ? (forMember ? `${firstName(forMember.name)}’s spending` : 'your spending') : targetName
      const href: Href =
        target.kind === 'group'
          ? `/groups/${target.id}`
          : target.kind === 'friend'
            ? `/friends/${target.id}`
            : forMember
              ? `/family/${forMember.id}`
              : '/spending'
      router.back()
      if (editingRepeat) {
        toast('Recurring expense updated')
        return
      }
      if (repeat !== 'never') {
        toast(`“${desc}” repeats ${REPEAT_LABELS[repeat].toLowerCase()}`, { action: { label: 'View', onPress: () => router.push('/recurring') } })
        return
      }
      toast(editing ? 'Expense updated' : `Expense added to ${where}`, editing ? {} : { action: { label: 'View', onPress: () => router.push(href) } })
    }

    sent.current = true
    // A new expense is on the page before the server has it, so there's
    // nothing to wait for. Without a connection there is: it would only be
    // sent once that's back, and lost if the app is closed before then.
    if (!editing && repeat === 'never' && convex.connectionState().isWebSocketConnected) {
      done()
      // The signal can go right as you press Add. Its row is dimmed until
      // it's saved; this says why not to close the app before.
      const slow = setTimeout(() => {
        // Not once you've signed out: it's lost then, and not the next person's to see.
        if (isCurrent(convex)) toast(`Still saving “${desc}”. Keep Settlr open.`)
      }, SLOW_SAVE_MS)
      save().finally(() => clearTimeout(slow)).catch(async (err) => {
        // Opened over a sheet that's still closing, its Back would close it.
        await left.promise
        giveBack(
          { target, amount, description, category, customCategory, date, currency, groupSplit, friendSplit, paymentMethod, cardId, bankId, forMember, tags, receipt, paidIn },
          errorText(err),
        )
        toast(`“${desc}” wasn’t added`, { tone: 'bad' })
        router.push({ pathname: '/add', params: { refused: '1' } })
      })
      return
    }
    setPending(true)
    try {
      await save()
      done()
    } catch (err) {
      sent.current = false
      setError(errorText(err))
    } finally {
      setPending(false)
    }
  }

  async function stopRepeating() {
    const ok = await confirm({
      title: `Stop repeating “${description.trim() || 'this'}”?`,
      body: 'What it already added stays. No new ones are added.',
      confirm: 'Stop',
      destructive: true,
      icon: Icons.repeat,
    })
    if (!ok || sent.current) return
    sent.current = true
    setPending(true)
    try {
      await removeRecurring({ recurringId: params.recurring as Id<'recurring'> })
      router.back()
      toast('Stopped repeating')
    } catch (err) {
      sent.current = false
      setError(errorText(err))
    } finally {
      setPending(false)
    }
  }

  const look = categoryLook({ category, customCategory })
  const keyHeight = screen < 720 ? 46 : screen < 800 ? 52 : 58
  const shownAmount = fixedAmount ? centsToAmount(cents) : amount
  const amountSize = shownAmount.length > 14 ? 34 : shownAmount.length > 9 ? 52 : shownAmount.length > 6 ? 62 : 76
  const indian = currency === 'INR'
  const sum = !fixedAmount && isSum(amount)
  const label = `${description.trim() || 'This expense'} · ${money(cents, currency)}`
  const leavesOut = [receipt ? 'The receipt' : null, tags.length ? 'the tags' : null, shownCard ? 'the card' : null].filter(Boolean).join(', ')

  /** What a receipt said, into the form. */
  function fill(scanned: Scanned, items = false) {
    if (scanned.description && !description.trim()) setDescription(scanned.description)
    if (scanned.category) {
      setCategory(scanned.category)
      setCustomCategory(null)
      setCategoryPicked(true)
    }
    if (scanned.date) setDate(scanned.date)
    if (items && scanned.items?.length && groupSplit) {
      setPaidIn(null)
      setSplitTouched(true)
      setGroupSplit({
        ...groupSplit,
        mode: 'items',
        inputs: {},
        items: scanned.items.map((item) => ({ ...item, memberIds: order })),
        extraCents: scanned.extraCents ?? 0,
      })
      setSheet('items')
      return
    }
    if (!scanned.amountCents) return
    if (groupSplit?.mode === 'items') setGroupSplit({ ...groupSplit, mode: 'equal', items: undefined, extraCents: undefined })
    setAmount(centsToAmount(scanned.amountCents))
    if (target.kind !== 'group') {
      if (scanned.currency) setCurrency(scanned.currency)
    } else if (scanned.currency && scanned.currency !== currency) {
      // Paid in another currency than the group's: it needs a rate.
      setPaidIn(null)
      setSheet('paidIn')
    } else setPaidIn(null)
  }

  function onKey(key: Key) {
    // The amount comes from the lines or the rate: change it there.
    if (byItem) setSheet('items')
    else if (foreign) setSheet('paidIn')
    else setAmount((a) => pressKey(a, key))
  }

  return (
    <View style={[styles.flex, { backgroundColor: colors.surface, paddingTop: insets.top + 4, paddingBottom: insets.bottom + 14 }]}>
      <TopBar
        close
        title={editingRepeat ? 'Edit recurring' : editing ? 'Edit expense' : 'New expense'}
        actions={
          editingRepeat ? (
            <Button size="md" variant="dangerTonal" onPress={stopRepeating} disabled={pending} style={{ marginRight: 6 }}>
              Stop repeating
            </Button>
          ) : editing ? null : (
            <Chip tone="accent" icon={Icons.spark} height={40} onPress={() => router.replace('/assistant')} style={{ marginRight: 6 }}>
              Say it
            </Chip>
          )
        }
      />

      <View style={styles.where}>
        <Sub weight={600}>In</Sub>
        <Chip
          height={40}
          leading={
            target.kind === 'group' ? (
              <GroupTile id={target.id} name={targetName} size={28} radius={10} />
            ) : target.kind === 'friend' ? (
              <Avatar id={target.id} name={targetName} size="xs" />
            ) : (
              <Tile hue="gray" size={28} radius={10} icon={Icons.wallet} iconSize={15} />
            )
          }
          iconRight={editing ? undefined : Icons.chevD}
          onPress={editing ? undefined : () => setSheet('where')}
          accessibilityLabel={`Where it goes: ${targetName}`}
        >
          {targetName}
        </Chip>
      </View>

      <View style={styles.amountArea}>
        <View style={styles.amountRow} accessibilityLabel={`Amount ${money(cents, currency)}`}>
          <Text display weight={700} size={amountSize > 50 ? 34 : 24} lineHeight={amountSize > 50 ? 50 : 36} color="faint">
            {currencySymbol(currency)}
          </Text>
          <Text display weight={800} size={amountSize} lineHeight={amountSize + 4} tracking={-0.05} tabular numberOfLines={1} adjustsFontSizeToFit>
            {displayAmount(shownAmount, indian)}
          </Text>
          <View style={[styles.caret, { backgroundColor: colors.accent, height: amountSize * 0.7 }]} />
        </View>
        {sum ? <Badge center tone="accent" size="lg">{`= ${money(cents, currency)}`}</Badge> : null}
        {foreign ? <Badge center tone="accent" size="lg">{`${money(foreign.amountCents, foreign.currency)} at ${foreign.rate}`}</Badge> : null}
        {shareLine ? (
          <Text weight={700} size={14} tabular color={shareColor} align="center" numberOfLines={1}>
            {shareLine}
          </Text>
        ) : null}
      </View>

      <View style={styles.details}>
        <View style={[styles.descRow, { backgroundColor: colors.surface2 }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Category: ${look.name}`}
            onPress={() => setSheet('category')}
            android_ripple={ripple(colors.text, { borderless: true, radius: 26 })}
          >
            <CategoryTile category={category} customCategory={customCategory} />
          </Pressable>
          <TextInput
            accessibilityLabel="Description"
            value={description}
            onChangeText={setDescription}
            placeholder="What was it for?"
            placeholderTextColor={colors.faint}
            maxLength={80}
            selectionColor={colors.accent}
            returnKeyType="done"
            style={[styles.descInput, { color: colors.text }]}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Change category"
            onPress={() => setSheet('category')}
            android_ripple={ripple(colors.text, { borderless: true, radius: 44 })}
            hitSlop={6}
          >
            <Badge size="lg" bg={colors.surface} fg={colors.text} icon={categoryPicked ? undefined : Icons.spark}>
              {look.name}
            </Badge>
          </Pressable>
        </View>
        {offered.length > 0 ? (
          <ScrollView
            horizontal
            style={{ flexGrow: 0 }}
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.chips}
            accessibilityLabel="Suggestions"
          >
            {offered.map((habit) => (
              <Chip
                key={habit.description}
                tone="accent"
                icon={Icons.history}
                onPress={() => pickHabit(habit)}
                accessibilityLabel={`Use ${habit.description}, ${categoryLook(habit).name}`}
              >
                {habit.description}
              </Chip>
            ))}
          </ScrollView>
        ) : null}
        <ScrollView horizontal style={{ flexGrow: 0 }} showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.chips}>
          <Chip
            icon={Icons.cal}
            onPress={pickDate}
            accessibilityLabel={editingRepeat ? `Next date: ${shortDate(date, today)}` : `Date: ${dateChip(date, today)}`}
          >
            {editingRepeat ? `Next ${shortDate(date, today)}` : dateChip(date, today)}
          </Chip>
          {target.kind !== 'personal' ? (
            <>
              <Chip
                leading={
                  target.kind === 'group' && groupSplit ? (
                    <Avatar id={groupSplit.payer} name={payerName === 'you' ? 'You' : payerName} me={groupSplit.payer === meId} size="xs" />
                  ) : (
                    <Avatar id={friend?.id} name={payerName === 'you' ? 'You' : payerName} me={friendSplit.paidBy === 'me'} size="xs" />
                  )
                }
                iconRight={Icons.chevD}
                onPress={() => setSheet('split')}
              >
                {`Paid by ${payerName}`}
              </Chip>
              <Chip tone="accent" icon={Icons.split} iconRight={Icons.chevD} onPress={() => setSheet('split')}>
                {splitChip}
              </Chip>
            </>
          ) : null}
          {target.kind === 'personal' && (forMember || (family?.length ?? 0) > 0) ? (
            <Chip
              icon={Icons.family}
              tone={forMember ? 'accent' : 'neutral'}
              iconRight={Icons.chevD}
              onPress={() => setSheet('for')}
              accessibilityLabel={`For: ${forMember ? forMember.name : 'you'}`}
            >
              {forMember ? `For ${firstName(forMember.name)}` : 'For you'}
            </Chip>
          ) : null}
          {target.kind !== 'group' ? (
            <Chip iconRight={Icons.chevD} onPress={() => setSheet('currency')} accessibilityLabel={`Currency: ${currency}`}>
              {`${currencySymbol(currency)} ${currency}`}
            </Chip>
          ) : (
            <Chip
              iconRight={Icons.chevD}
              tone={foreign ? 'accent' : 'neutral'}
              onPress={() => (byItem ? toast(`The lines are in ${currency}, the group’s currency.`) : setSheet('paidIn'))}
              accessibilityLabel={foreign ? `Paid in ${foreign.currency}` : `Currency: ${currency}, the group's`}
            >
              {foreign ? `Paid in ${foreign.currency}` : `${currencySymbol(currency)} ${currency}`}
            </Chip>
          )}
          <Chip
            icon={shownBank ? Icons.bank : paymentMethod ? Icons[paymentMethod === 'upi' ? 'phone' : paymentMethod] : Icons.wallet}
            tone={paymentMethod ? 'accent' : 'neutral'}
            iconRight={Icons.chevD}
            onPress={() => setSheet('method')}
            accessibilityLabel={
              shownCard
                ? `Paid with: ${cardLabel(shownCard)}`
                : shownBank
                  ? `Paid with: ${bankLabel(shownBank)}`
                  : paymentMethod ? `Paid with: ${methodName(paymentMethod)}` : 'Paid with: not noted'
            }
          >
            {paidWith(paymentMethod, shownCard, shownBank)}
          </Chip>
        </ScrollView>
        <ScrollView horizontal style={{ flexGrow: 0 }} showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.chips}>
          {/* A repeat carries no receipt or tags. */}
          {editingRepeat ? null : (
            <Chip
              icon={receipt ? Icons.receipt : Icons.scan}
              tone={receipt ? 'accent' : 'neutral'}
              onPress={() => setSheet('receipt')}
              accessibilityLabel={receipt ? 'Receipt attached' : 'Scan or attach a receipt'}
            >
              {receipt ? 'Receipt' : 'Scan'}
            </Chip>
          )}
          {editing && !editingRepeat ? null : (
            <Chip
              icon={Icons.repeat}
              tone={repeat === 'never' ? 'neutral' : 'accent'}
              onPress={() =>
                pro === false && !editingRepeat
                  ? pitchPro({
                      icon: Icons.repeat,
                      title: 'Repeat bills with Pro',
                      body: 'Rent, Wi-Fi and subscriptions add themselves on the day, with the same split.',
                    })
                  : setSheet('repeat')
              }
              accessibilityLabel={`Repeat: ${repeat === 'never' ? 'never' : REPEAT_LABELS[repeat].toLowerCase()}`}
            >
              {repeat === 'never' ? 'Repeat' : REPEAT_LABELS[repeat]}
            </Chip>
          )}
          {editingRepeat ? null : (
            <Chip icon={Icons.hash} tone={tags.length ? 'accent' : 'neutral'} onPress={() => setSheet('tags')} accessibilityLabel={tags.length ? `Tags: ${tags.join(', ')}` : 'Add tags'}>
              {tags.length > 1 ? `${tags[0]} +${tags.length - 1}` : (tags[0] ?? 'Tags')}
            </Chip>
          )}
        </ScrollView>
        {showIosDate ? (
          <DateTimePicker value={new Date(`${date}T12:00:00`)} mode="date" onChange={(_, v) => v && setDate(localIsoDate(v))} />
        ) : null}
      </View>

      <View style={styles.keypad}>
        <Keypad onKey={onKey} height={keyHeight} />
      </View>

      {error ? (
        <Text weight={700} size={13.5} color="owe" align="center" style={{ paddingHorizontal: 16, paddingTop: 10 }} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
      {error ? (
        <View style={{ alignItems: 'center', paddingTop: 6 }}>
          <UpgradeButton message={error} />
        </View>
      ) : null}
      <View style={styles.submit}>
        <Button wide size="xl" icon={Icons.check} onPress={submit} loading={pending} haptic={false}>
          {editing ? 'Save changes' : 'Add expense'}
        </Button>
      </View>

      <WhereSheet
        open={sheet === 'where'}
        onClose={() => setSheet(null)}
        target={target}
        groups={(groups ?? []).filter((g) => !g.archived)}
        friends={friends ?? []}
        onPick={(t) => {
          setTarget(t)
          setGroupSplit(null)
          setPaidIn(null)
          setSplitTouched(false)
          setFriendSplit({ paidBy: 'me', split: 'equal', owedCents: 0 })
          if (t.kind !== 'group') setCurrency(prefs.currency)
          setSheet(null)
        }}
        onNew={() => {
          setSheet(null)
          router.push('/friends/new')
        }}
      />
      {target.kind === 'group' && group && groupSplit ? (
        <GroupSplitSheet
          open={sheet === 'split'}
          onClose={() => setSheet(null)}
          members={group.members.map((m) => ({ id: m.id, name: m.name, netCents: m.netCents }))}
          meId={meId}
          groupName={group.name}
          currency={currency}
          amountCents={cents}
          description={description}
          split={groupSplit}
          onChange={(next) => {
            setSplitTouched(true)
            setGroupSplit(next)
          }}
          // What a repeat will add isn't in the balance yet.
          editing={editing && !editingRepeat && existing?.kind === 'group' ? existing : null}
          stays={stays}
          nights={nightsShares(group.members, group)}
          onItems={() => setSheet('items')}
          onLetThemClaim={
            editing
              ? undefined
              : () => {
                  setSheet(null)
                  router.replace({ pathname: '/bill/new', params: { groupId: group.id } })
                }
          }
        />
      ) : null}
      {target.kind === 'group' && group && groupSplit ? (
        <>
          <ItemsSheet
            open={sheet === 'items'}
            onClose={() => setSheet(null)}
            bill={{ items: groupSplit.items ?? [], extraCents: groupSplit.extraCents ?? 0 }}
            onDone={(bill) => {
              setSplitTouched(true)
              setPaidIn(null)
              setGroupSplit({ ...groupSplit, mode: 'items', inputs: {}, ...bill })
            }}
            members={group.members}
            meId={meId}
            currency={currency}
            onScan={() => setSheet('receipt')}
          />
          <PaidInSheet
            open={sheet === 'paidIn'}
            onClose={() => setSheet(null)}
            value={foreign}
            onChange={(next) => {
              // Back to the group's currency: the keypad has the amount again.
              if (!next && foreign) setAmount(centsToAmount(cents))
              setPaidIn(next)
            }}
            currency={currency}
            groupName={group.name}
            date={date}
            today={today}
            amountCents={amountCents(amount)}
          />
        </>
      ) : null}
      <ReceiptSheet
        open={sheet === 'receipt'}
        onClose={() => setSheet(null)}
        value={receipt}
        onChange={setReceipt}
        onFill={(scanned) => fill(scanned)}
        onFillItems={target.kind === 'group' ? (scanned) => fill(scanned, true) : undefined}
        today={today}
      />
      <RepeatSheet
        open={sheet === 'repeat'}
        onClose={() => setSheet(null)}
        value={repeat}
        onChange={setRepeat}
        date={date}
        today={today}
        kicker={label}
        leavesOut={leavesOut ? leavesOut.charAt(0).toUpperCase() + leavesOut.slice(1) : null}
        always={editingRepeat}
      />
      <TagsSheet
        open={sheet === 'tags'}
        onClose={() => setSheet(null)}
        tags={tags}
        onChange={setTags}
        months={[today.slice(0, 7), addDays(`${today.slice(0, 7)}-01`, -1).slice(0, 7)]}
        kicker={description.trim() || 'This expense'}
      />
      <CategoriesSheet open={sheet === 'categories'} onClose={() => setSheet(null)} />
      {target.kind === 'friend' && friend ? (
        <FriendSplitSheet
          open={sheet === 'split'}
          onClose={() => setSheet(null)}
          friend={{ id: friend.id, name: friend.name }}
          currency={currency}
          amountCents={cents}
          split={friendSplit}
          onChange={setFriendSplit}
        />
      ) : null}
      <Sheet open={sheet === 'category'} onClose={() => setSheet(null)} label="Category">
        <SheetTitle>Category</SheetTitle>
        <View style={styles.categoryGrid}>
          {[
            ...CATEGORIES.map((c) => ({ key: c as string, category: c, customCategory: null })),
            // Yours, and the expense's own if it's someone else's.
            ...[
              ...(customCategory && !ownCategories?.some((c) => c.id === customCategory.id) ? [customCategory] : []),
              ...(ownCategories ?? []),
            ].map((c) => ({ key: c.id, category: 'other' as Category, customCategory: c })),
          ].map((option) => {
            const selected = option.key === (customCategory?.id ?? category)
            return (
              <Pressable
                key={option.key}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => {
                  setCategory(option.category)
                  setCustomCategory(option.customCategory)
                  setCategoryPicked(true)
                  setSheet(null)
                }}
                android_ripple={ripple(colors.accentInk)}
                style={[styles.categoryCell, selected && { backgroundColor: colors.accentSoft }]}
              >
                <CategoryTile category={option.category} customCategory={option.customCategory} size={50} radius={17} iconSize={24} />
                <Text weight={700} size={13} numberOfLines={1}>
                  {categoryLook(option).name}
                </Text>
              </Pressable>
            )
          })}
        </View>
        <View style={styles.sheetActions}>
          <Button wide variant="neutral" size="md" icon={Icons.tag} onPress={() => setSheet('categories')}>
            Your categories
          </Button>
        </View>
      </Sheet>
      <Sheet open={sheet === 'for'} onClose={() => setSheet(null)} label="Who it was for">
        <SheetTitle kicker="Not split: it stays your spending">Who was it for?</SheetTitle>
        <View style={{ paddingVertical: 8 }}>
          {[
            null,
            ...(forMember && !family?.some((m) => m.id === forMember.id) ? [forMember] : []),
            ...(family ?? []).map((m) => ({ id: m.id, name: m.name })),
          ].map((m) => (
            <Row
              key={m?.id ?? 'me'}
              minHeight={56}
              leading={m ? <Avatar id={m.id} name={m.name} size="sm" /> : <Avatar name="You" me size="sm" />}
              title={m ? m.name : 'You'}
              accessibilityLabel={m ? m.name : 'You'}
              end={(forMember?.id ?? null) === (m?.id ?? null) ? <Icons.check color={colors.accent} size={20} /> : null}
              onPress={() => {
                setForMember(m)
                setSheet(null)
              }}
            />
          ))}
        </View>
      </Sheet>
      <Sheet open={sheet === 'method'} onClose={() => setSheet(null)} label="Paid with">
        <SheetTitle kicker={banks.length > 0 ? 'Pay from a bank and its balance goes down' : "Just a note: it doesn't change any balance"}>How was it paid?</SheetTitle>
        <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ paddingVertical: 8 }}>
          {[...PAYMENT_METHODS, null].map((m) => {
            const MethodIcon = m ? Icons[m === 'upi' ? 'phone' : m] : Icons.x
            return (
              <Row
                key={m ?? 'none'}
                minHeight={56}
                leading={<Tile size={40} radius={13} icon={MethodIcon} />}
                title={m ? methodName(m) : 'Not noted'}
                accessibilityLabel={m ? methodName(m) : 'Not noted'}
                end={paymentMethod === m && !shownCard && !shownBank ? <Icons.check color={colors.accent} size={20} /> : null}
                onPress={() => {
                  setPaymentMethod(m)
                  setCardId(null)
                  setBankId(null)
                  setSheet(null)
                }}
              />
            )
          })}
          {banks.length > 0 ? (
            <>
              <Label style={{ paddingHorizontal: 20, paddingTop: 14, paddingBottom: 4 }}>UPI from your bank</Label>
              {banks.map((b) => (
                <Row
                  key={b.id}
                  minHeight={56}
                  leading={<Tile hue="blue" size={40} radius={13} icon={Icons.bank} />}
                  title={bankLabel(b)}
                  subtitle={`Balance ${balanceText(b.balanceCents, b.currency)}`}
                  accessibilityLabel={bankLabel(b)}
                  end={shownBank?.id === b.id ? <Icons.check color={colors.accent} size={20} /> : null}
                  onPress={() => {
                    setPaymentMethod('upi')
                    setCardId(null)
                    setBankId(b.id)
                    setSheet(null)
                  }}
                />
              ))}
            </>
          ) : null}
          {youPaid && !editingRepeat && cards && cards.length > 0 ? (
            <>
              <Label style={{ paddingHorizontal: 20, paddingTop: 14, paddingBottom: 4 }}>Your cards</Label>
              {cards.map((c) => (
                <Row
                  key={c.id}
                  minHeight={56}
                  leading={<Tile hue="violet" size={40} radius={13} icon={Icons.card} />}
                  title={cardLabel(c)}
                  subtitle={cardDays(c)}
                  accessibilityLabel={cardLabel(c)}
                  end={shownCard?.id === c.id ? <Icons.check color={colors.accent} size={20} /> : null}
                  onPress={() => {
                    setPaymentMethod('card')
                    setCardId(c.id)
                    setBankId(null)
                    setSheet(null)
                  }}
                />
              ))}
            </>
          ) : null}
        </ScrollView>
      </Sheet>
      <Sheet open={sheet === 'currency'} onClose={() => setSheet(null)} label="Currency">
        <SheetTitle>Currency</SheetTitle>
        <View style={{ paddingVertical: 8 }}>
          {CURRENCIES.map((c) => (
            <Row
              key={c}
              minHeight={56}
              leading={<Tile size={40} radius={13} letter={currencySymbol(c)} />}
              title={c}
              end={c === currency ? <Icons.check color={colors.accent} size={20} /> : null}
              onPress={() => {
                setCurrency(c)
                setSheet(null)
              }}
            />
          ))}
        </View>
      </Sheet>
    </View>
  )
}

type Existing = {
  /** Editing a recurring expense: how often. `date` is then its next one. */
  repeats?: Exclude<Repeat, 'never'>
} & (
  | { kind: 'personal'; id: string; amountCents: number; description: string; category: Category; customCategory?: CustomCategory | null; date: string; currency: Currency; receiptId: string | null; tags: Array<string>; familyMember?: { id: string; name: string } | null; paymentMethod?: PaymentMethod | null; creditCardId?: string | null; bankAccountId?: string | null }
  | { kind: 'friend'; id: string; amountCents: number; description: string; category: Category; customCategory?: CustomCategory | null; date: string; currency: Currency; receiptId: string | null; tags: Array<string>; split: FriendSplit; paymentMethod?: PaymentMethod | null; creditCardId?: string | null; bankAccountId?: string | null }
  | {
      kind: 'group'
      id: string
      amountCents: number
      description: string
      category: Category
      customCategory?: CustomCategory | null
      date: string
      currency?: undefined
      receiptId: string | null
      tags: Array<string>
      original: PaidIn | null
      saved: Parameters<typeof splitFromSaved>[0]
      paymentMethod?: PaymentMethod | null
      creditCardId?: string | null
      bankAccountId?: string | null
    }
)

/** The expense being edited, read from wherever it lives. */
function useEditing(params: Params, editing: boolean): Existing | null {
  // Just the entry being edited, not the whole ledger or month.
  const personal = useQuery(api.personal.expense, editing && params.kind === 'personal' && params.edit ? { id: params.edit } : 'skip')
  const entry = useQuery(
    api.friends.entry,
    editing && params.kind === 'friend' && params.parent && params.edit
      ? { friendId: params.parent, entryId: params.edit }
      : 'skip',
  )
  const groupExpense = useQuery(
    api.groups.expense,
    editing && params.kind === 'group' && params.parent && params.edit ? { groupId: params.parent, expenseId: params.edit } : 'skip',
  )
  const repeats = useQuery(api.recurring.list, params.recurring ? {} : 'skip')
  if (!editing) return null
  if (params.recurring) {
    const r = repeats?.find((row) => row.id === params.recurring)
    if (!r) return null
    const common = {
      repeats: r.frequency,
      id: r.id,
      amountCents: r.amountCents,
      description: r.description,
      category: r.category,
      customCategory: r.customCategory,
      date: r.nextDate,
      receiptId: null,
      tags: [],
      paymentMethod: r.paymentMethod,
      bankAccountId: r.bankAccountId,
    }
    if (r.kind === 'personal') return { ...common, kind: 'personal', currency: r.currency, familyMember: r.familyMember }
    if (r.kind === 'friend') {
      return { ...common, kind: 'friend', currency: r.currency, split: { paidBy: r.paidBy === 'friend' ? 'friend' : 'me', split: r.split ?? 'equal', owedCents: 0 } }
    }
    return { ...common, kind: 'group', original: null, saved: { paidBy: r.paidBy ?? '', splitAmong: r.splitAmong ?? [], split: null } }
  }
  if (params.kind === 'personal') {
    const e = personal
    return e ? { kind: 'personal', ...e } : null
  }
  if (params.kind === 'friend') {
    const e = entry
    if (!e || e.kind !== 'expense') return null
    return {
      kind: 'friend',
      id: e.id,
      amountCents: e.amountCents,
      description: e.description,
      category: e.category,
      customCategory: e.customCategory ?? null,
      date: e.date,
      currency: e.currency,
      receiptId: e.receiptId ?? null,
      tags: e.tags ?? [],
      split: { paidBy: e.paidBy, split: e.split, owedCents: e.owedCents ?? 0 },
      paymentMethod: e.paymentMethod ?? null,
      creditCardId: e.creditCardId ?? null,
      bankAccountId: e.bankAccountId ?? null,
    }
  }
  if (params.kind === 'group' && groupExpense) {
    return {
      kind: 'group',
      id: groupExpense.id,
      amountCents: groupExpense.amountCents,
      description: groupExpense.description,
      category: groupExpense.category,
      customCategory: groupExpense.customCategory,
      date: groupExpense.date,
      receiptId: groupExpense.receiptId,
      tags: groupExpense.tags,
      original: groupExpense.original,
      paymentMethod: groupExpense.paymentMethod,
      creditCardId: groupExpense.creditCardId,
      bankAccountId: groupExpense.bankAccountId,
      saved: {
        paidBy: groupExpense.paidBy,
        splitAmong: groupExpense.splitAmong,
        split: groupExpense.split,
      },
    }
  }
  return null
}

type GroupItem = { id: string; name: string; currency: Currency; memberCount: number }
type FriendItem = { id: string; name: string; balances: Record<string, number> }

/** "Where does it go?": just you, a group, or a friend. */
function WhereSheet({
  open,
  onClose,
  target,
  groups,
  friends,
  onPick,
  onNew,
}: {
  open: boolean
  onClose: () => void
  target: Target
  groups: Array<GroupItem>
  friends: Array<FriendItem>
  onPick: (target: Target) => void
  onNew: () => void
}) {
  const colors = useColors()
  const [q, setQ] = useState('')
  const match = (name: string) => name.toLowerCase().includes(q.trim().toLowerCase())
  const on = (t: Target) => t.kind === target.kind && (t.kind === 'personal' || (target.kind !== 'personal' && t.id === target.id))
  const picked = { backgroundColor: colors.accentSoft, marginHorizontal: 8, borderRadius: 18, paddingLeft: 8, paddingRight: 10 }
  return (
    <Sheet open={open} onClose={onClose} height={0.84} label="Where does it go?">
      <SheetTitle>Where does it go?</SheetTitle>
      <View style={[styles.search, { backgroundColor: colors.surface2 }]}>
        <Icons.search color={colors.faint} size={18} />
        <TextInput
          accessibilityLabel="Search groups and friends"
          value={q}
          onChangeText={setQ}
          placeholder="Search groups and friends"
          placeholderTextColor={colors.faint}
          selectionColor={colors.accent}
          style={[styles.searchInput, { color: colors.text }]}
        />
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 12 }}>
        {match('personal') || !q ? (
          <>
            <Label style={styles.groupLabel}>Just you</Label>
            <Row
              style={on({ kind: 'personal' }) ? picked : undefined}
              leading={<Tile hue="gray" icon={Icons.wallet} />}
              title="Personal"
              subtitle="Only you · any currency"
              end={on({ kind: 'personal' }) ? <Checkbox checked /> : null}
              onPress={() => onPick({ kind: 'personal' })}
            />
          </>
        ) : null}
        {groups.filter((g) => match(g.name)).length > 0 ? <Label style={styles.groupLabel}>Groups</Label> : null}
        {groups
          .filter((g) => match(g.name))
          .map((g) => {
            const t: Target = { kind: 'group', id: g.id }
            return (
              <Row
                key={g.id}
                style={on(t) ? picked : undefined}
                leading={<GroupTile id={g.id} name={g.name} />}
                title={g.name}
                subtitle={`${g.memberCount} people · ${g.currency}`}
                end={on(t) ? <Checkbox checked /> : null}
                onPress={() => onPick(t)}
              />
            )
          })}
        {friends.filter((f) => match(f.name)).length > 0 ? <Label style={styles.groupLabel}>Friends</Label> : null}
        {friends
          .filter((f) => match(f.name))
          .map((f) => {
            const t: Target = { kind: 'friend', id: f.id }
            return (
              <Row
                key={f.id}
                style={on(t) ? picked : undefined}
                leading={<Avatar id={f.id} name={f.name} />}
                title={f.name}
                subtitle="Split equally or owed in full"
                end={on(t) ? <Checkbox checked /> : null}
                onPress={() => onPick(t)}
              />
            )
          })}
        <Row
          leading={<Tile bg={colors.surface2} fg={colors.accentInk} icon={Icons.userPlus} />}
          title="Someone new"
          titleColor={colors.accentInk}
          subtitle="Add a friend first"
          onPress={onNew}
        />
      </ScrollView>
    </Sheet>
  )
}

const MODES: Array<{ value: Exclude<GroupMode, 'items'>; label: string; hint: string }> = [
  { value: 'equal', label: 'Equally', hint: 'Everyone ticked pays the same.' },
  { value: 'exact', label: 'Amounts', hint: 'Type what each person owes.' },
  { value: 'percent', label: '%', hint: 'Percentages that add up to 100.' },
  { value: 'shares', label: 'Shares', hint: 'e.g. 2 for a couple, 1 for one person.' },
]

/** "Who paid, who shares" for a group: the payer, the mode and each share. */
function GroupSplitSheet({
  open,
  onClose,
  members,
  meId,
  groupName,
  currency,
  amountCents,
  description,
  split,
  onChange,
  editing,
  stays,
  nights,
  onItems,
  onLetThemClaim,
}: {
  open: boolean
  onClose: () => void
  members: Array<{ id: string; name: string; netCents: number }>
  meId: string
  groupName: string
  currency: Currency
  amountCents: number
  description: string
  split: GroupSplit
  onChange: (split: GroupSplit) => void
  editing: { saved: Parameters<typeof splitFromSaved>[0]; amountCents: number } | null
  /** On a trip where people came and went. */
  stays: boolean
  /** Shares by nights stayed, when they can be told. */
  nights: Record<string, number> | null
  /** Opens the bill's lines, to tick who had what. */
  onItems: () => void
  /** Opens "Split a bill" instead, for the table to claim item by item. */
  onLetThemClaim?: () => void
}) {
  const colors = useColors()
  const order = members.map((m) => m.id)
  const owed = groupOwed(split, amountCents, order)
  const problem = groupSplitProblem(split, amountCents, order)
  const mode = MODES.find((m) => m.value === split.mode)
  const me = members.find((m) => m.id === meId)
  // Your balance before this expense (without its old version when editing).
  const before =
    (me?.netCents ?? 0) -
    (editing
      ? effectFor(meId, editing.saved.paidBy, editing.amountCents, groupOwed(splitFromSaved(editing.saved, order), editing.amountCents, order))
      : 0)
  const after = before + effectFor(meId, split.payer, amountCents, owed)

  function setMode(next: GroupMode) {
    onChange({ ...split, mode: next, items: undefined, extraCents: undefined, inputs: next === 'equal' ? {} : seedInputs(next, order, amountCents) })
  }
  function bump(id: string, by: number) {
    const value = Math.min(99, Math.max(0, (split.inputs[id] ?? 0) + by))
    onChange({ ...split, inputs: { ...split.inputs, [id]: value } })
  }
  const name = (id: string) => (id === meId ? 'You' : (members.find((m) => m.id === id)?.name ?? ''))

  return (
    <Sheet open={open} onClose={onClose} height={0.9} label="Who paid, who shares">
      <SheetTitle kicker={`${description.trim() || 'This expense'} · ${money(amountCents, currency)}`}>Who paid, who shares</SheetTitle>
      <Text weight={700} size={13} color="muted" style={styles.flabel}>
        Paid by
      </Text>
      <ScrollView horizontal style={{ flexGrow: 0 }} showsHorizontalScrollIndicator={false} contentContainerStyle={styles.payers}>
        {members.map((m) => {
          const on = split.payer === m.id
          return (
            <Pressable
              key={m.id}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`Paid by ${name(m.id)}`}
              onPress={() => onChange({ ...split, payer: m.id })}
              android_ripple={ripple(colors.accentInk, { borderless: true, radius: 34 })}
              style={styles.payer}
            >
              <View style={[styles.payerRing, on && { borderColor: colors.accent }]}>
                <Avatar id={m.id} name={name(m.id)} me={m.id === meId} size="xl" style={{ width: 50, height: 50 }} />
              </View>
              <Text weight={700} size={12.5} numberOfLines={1}>
                {m.id === meId ? 'You' : firstName(m.name)}
              </Text>
            </Pressable>
          )
        })}
      </ScrollView>
      <View style={{ paddingHorizontal: 16, paddingTop: 12 }}>
        <Segmented value={split.mode as Exclude<GroupMode, 'items'>} options={MODES} onChange={setMode} height={46} label="How to split" />
        <View style={styles.hintRow}>
          <Sub style={styles.flex}>
            {split.mode === 'equal' && stays ? 'On a trip, it starts with whoever was there that day.' : (mode?.hint ?? 'By the bill’s lines: who had what.')}
          </Sub>
          <Badge tone="accent">{`${owed.size} ${owed.size === 1 ? 'person' : 'people'}`}</Badge>
        </View>
        {split.mode === 'shares' && nights ? (
          <View style={styles.hintRow}>
            <Chip icon={Icons.bed} tone="accent" onPress={() => onChange({ ...split, inputs: { ...Object.fromEntries(order.map((id) => [id, 0])), ...nights } })}>
              By nights stayed
            </Chip>
          </View>
        ) : null}
        {split.mode === 'percent' ? (
          <View style={styles.hintRow}>
            <Chip icon={Icons.split} tone="accent" onPress={() => onChange({ ...split, inputs: seedInputs('percent', order, amountCents) })}>
              Even out
            </Chip>
          </View>
        ) : null}
        {split.mode === 'equal' || split.mode === 'items' ? (
          <View style={styles.hintRow}>
            <Chip icon={Icons.list} tone={split.mode === 'items' ? 'accent' : 'line'} onPress={onItems}>
              {split.mode === 'items' ? 'Change the lines' : 'Split by item'}
            </Chip>
            {onLetThemClaim ? (
              <Chip icon={Icons.link} tone="line" onPress={onLetThemClaim}>
                Let them claim items
              </Chip>
            ) : null}
          </View>
        ) : null}
      </View>
      <ScrollView style={styles.flex} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 4 }}>
        {members.map((m) => {
          const share = owed.get(m.id) ?? 0
          if (split.mode === 'equal') {
            const on = split.included.includes(m.id)
            return (
              <Row
                key={m.id}
                minHeight={58}
                leading={<Avatar id={m.id} name={name(m.id)} me={m.id === meId} size="sm" />}
                title={name(m.id)}
                titleSize={15}
                end={
                  <View style={styles.rowEnd}>
                    <Text weight={800} size={15.5} tabular style={{ opacity: on ? 1 : 0.35 }}>
                      {money(share, currency)}
                    </Text>
                    <Checkbox checked={on} />
                  </View>
                }
                onPress={() =>
                  onChange({
                    ...split,
                    included: on ? split.included.filter((id) => id !== m.id) : order.filter((id) => id === m.id || split.included.includes(id)),
                  })
                }
                accessibilityLabel={`${name(m.id)}, ${on ? 'sharing' : 'not sharing'}`}
              />
            )
          }
          if (split.mode === 'exact') {
            return (
              <Row
                key={m.id}
                minHeight={58}
                leading={<Avatar id={m.id} name={name(m.id)} me={m.id === meId} size="sm" />}
                title={name(m.id)}
                titleSize={15}
                end={
                  <AmountBox
                    currency={currency}
                    cents={split.inputs[m.id] ?? 0}
                    label={`Amount for ${name(m.id)}`}
                    onChange={(c) => onChange({ ...split, inputs: { ...split.inputs, [m.id]: c } })}
                  />
                }
              />
            )
          }
          return (
            <Row
              key={m.id}
              minHeight={58}
              leading={<Avatar id={m.id} name={name(m.id)} me={m.id === meId} size="sm" />}
              title={name(m.id)}
              titleSize={15}
              subtitle={
                split.mode === 'items' ? undefined : (
                  <Text weight={700} size={13} tabular color="muted">
                    {money(share, currency)}
                  </Text>
                )
              }
              end={
                split.mode === 'items' ? (
                  <Text weight={800} size={15.5} tabular style={{ opacity: share > 0 ? 1 : 0.35 }}>
                    {money(share, currency)}
                  </Text>
                ) : split.mode === 'percent' ? (
                  <PercentBox bps={split.inputs[m.id] ?? 0} label={`Percent for ${name(m.id)}`} onChange={(bps) => onChange({ ...split, inputs: { ...split.inputs, [m.id]: bps } })} />
                ) : (
                  <View style={styles.rowEnd}>
                    <StepButton icon={Icons.minus} label={`Less for ${name(m.id)}`} onPress={() => bump(m.id, -1)} />
                    <Text weight={800} size={16} tabular align="center" style={{ width: 46 }}>
                      {split.inputs[m.id] ?? 0}
                    </Text>
                    <StepButton icon={Icons.plus} label={`More for ${name(m.id)}`} onPress={() => bump(m.id, 1)} />
                  </View>
                )
              }
            />
          )
        })}
      </ScrollView>
      <View style={[styles.preview, { backgroundColor: colors.surface2 }]}>
        <View style={styles.flex}>
          <Label>Your balance in {groupName}</Label>
          <View style={[styles.rowEnd, { marginTop: 3 }]}>
            <Text weight={800} size={16} tabular color="muted">
              {signedMoney(before, currency)}
            </Text>
            <Icons.arrowR color={colors.faint} size={15} />
            <Text weight={800} size={16} tabular color={after > 0 ? colors.owed : after < 0 ? colors.owe : colors.text}>
              {signedMoney(after, currency)}
            </Text>
          </View>
        </View>
        <Text weight={700} size={12} lineHeight={16} align="right" color={problem ? colors.owe : colors.muted} style={{ width: 140 }}>
          {problem ?? (after > 0 ? 'you’re owed after this' : after < 0 ? 'you owe after this' : 'all square after this')}
        </Text>
      </View>
      <View style={styles.sheetActions}>
        <Button wide onPress={onClose} disabled={Boolean(problem)} style={{ height: 56 }}>
          Done
        </Button>
      </View>
    </Sheet>
  )
}

/** A friend expense: who paid, and equally, in full or an exact amount. */
function FriendSplitSheet({
  open,
  onClose,
  friend,
  currency,
  amountCents,
  split,
  onChange,
}: {
  open: boolean
  onClose: () => void
  friend: { id: string; name: string }
  currency: Currency
  amountCents: number
  split: FriendSplit
  onChange: (split: FriendSplit) => void
}) {
  const colors = useColors()
  const first = firstName(friend.name)
  const owed = friendOwed(split, amountCents)
  const effect = friendEffect(split, amountCents)
  const problem = friendSplitProblem(split, amountCents)
  const other = split.paidBy === 'me' ? first : 'You'
  return (
    <Sheet open={open} onClose={onClose} label="Who paid, who owes">
      <SheetTitle kicker={money(amountCents, currency)}>Who paid, who owes</SheetTitle>
      <Text weight={700} size={13} color="muted" style={styles.flabel}>
        Paid by
      </Text>
      <View style={[styles.payers, { paddingHorizontal: 20 }]}>
        {(['me', 'friend'] as const).map((who) => {
          const on = split.paidBy === who
          return (
            <Pressable
              key={who}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`Paid by ${who === 'me' ? 'you' : first}`}
              onPress={() => onChange({ ...split, paidBy: who })}
              android_ripple={ripple(colors.accentInk, { borderless: true, radius: 34 })}
              style={styles.payer}
            >
              <View style={[styles.payerRing, on && { borderColor: colors.accent }]}>
                <Avatar id={who === 'me' ? undefined : friend.id} name={who === 'me' ? 'You' : friend.name} me={who === 'me'} size="xl" style={{ width: 50, height: 50 }} />
              </View>
              <Text weight={700} size={12.5}>
                {who === 'me' ? 'You' : first}
              </Text>
            </Pressable>
          )
        })}
      </View>
      <View style={{ paddingHorizontal: 16, paddingTop: 12, gap: 12 }}>
        <Segmented
          value={split.split}
          onChange={(s) => onChange({ ...split, split: s, owedCents: s === 'exact' && !split.owedCents ? Math.floor(amountCents / 2) : split.owedCents })}
          options={[
            { value: 'equal', label: 'Equally' },
            { value: 'full', label: 'In full' },
            { value: 'exact', label: 'Amount' },
          ]}
          label="How to split"
        />
        {split.split === 'exact' ? (
          <View style={styles.exactRow}>
            <Text weight={700} size={15} style={styles.flex}>
              {other} {other === 'You' ? 'owe' : 'owes'}
            </Text>
            <AmountBox currency={currency} cents={split.owedCents} label={`What ${other} owes`} onChange={(c) => onChange({ ...split, owedCents: c })} />
          </View>
        ) : null}
      </View>
      <View style={[styles.preview, { backgroundColor: colors.surface2, marginTop: 16 }]}>
        <View style={styles.flex}>
          <Label>Afterwards for this expense</Label>
          <Text weight={800} size={16} tabular color={problem ? colors.owe : effect > 0 ? colors.owed : colors.owe} style={{ marginTop: 3 }}>
            {problem ?? (effect > 0 ? `${first} owes you ${money(owed, currency)}` : `You owe ${first} ${money(owed, currency)}`)}
          </Text>
        </View>
      </View>
      <View style={styles.sheetActions}>
        <Button wide onPress={onClose} disabled={Boolean(problem)} style={{ height: 56 }}>
          Done
        </Button>
      </View>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  where: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, marginTop: 2 },
  amountArea: { flex: 1, minHeight: 96, alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 16 },
  amountRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 4, maxWidth: '100%' },
  caret: { width: 3, borderRadius: 2, marginTop: 12 },
  details: { paddingHorizontal: 16, gap: 10 },
  descRow: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 60, paddingLeft: 8, paddingRight: 10, borderRadius: 20 },
  descInput: { flex: 1, minWidth: 0, fontFamily: fonts.sans[700], fontSize: 16, paddingVertical: 8 },
  chips: { gap: 8 },
  keypad: { paddingHorizontal: 16, paddingTop: 14 },
  submit: { paddingHorizontal: 16, paddingTop: 12 },
  categoryGrid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 12, paddingVertical: 12 },
  categoryCell: { width: '25%', alignItems: 'center', gap: 6, paddingVertical: 12, borderRadius: 18, overflow: 'hidden' },
  search: { marginHorizontal: 16, marginTop: 14, marginBottom: 6, height: 50, borderRadius: 999, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16 },
  searchInput: { flex: 1, fontFamily: fonts.sans[600], fontSize: 15 },
  groupLabel: { paddingHorizontal: 20, paddingTop: 14, paddingBottom: 4 },
  flabel: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 10 },
  payers: { flexDirection: 'row', gap: 14, paddingHorizontal: 20 },
  payer: { alignItems: 'center', gap: 6, width: 60 },
  payerRing: { borderWidth: 2.5, borderColor: 'transparent', borderRadius: 30, padding: 2.5 },
  hintRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 8, paddingHorizontal: 4 },
  rowEnd: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  preview: { marginHorizontal: 16, marginTop: 6, paddingVertical: 12, paddingHorizontal: 16, borderRadius: 20, flexDirection: 'row', alignItems: 'center', gap: 10 },
  sheetActions: { paddingHorizontal: 16, paddingTop: 12 },
  exactRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 4 },
})
