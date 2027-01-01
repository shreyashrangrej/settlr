'use client'

import { useState } from 'react'
import { useConvexMutation } from '@convex-dev/react-query'
import {
  ArrowLeft,
  Banknote,
  Bitcoin,
  Car,
  ChartCandlestick,
  ChartPie,
  ChevronDown,
  Coins,
  HandCoins,
  Hourglass,
  House,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  Umbrella,
  Watch,
  type LucideIcon,
} from 'lucide-react'

import { IconTile, labelTint } from '#/components/category'
import { FormDialog } from '#/components/form-dialog'
import { AmountInput, CurrencySelect, DatePicker, SelectField } from '#/components/form-fields'
import { useAction } from '#/components/ledger'
import { Button } from '#/components/ui/button'
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '#/components/ui/field'
import { Input } from '#/components/ui/input'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from '#/components/ui/input-group'
import { Spinner } from '#/components/ui/spinner'
import { Tabs, TabsList, TabsTrigger } from '#/components/ui/tabs'
import { Textarea } from '#/components/ui/textarea'
import { localIsoDate } from '#/lib/local-today'
import { readPreferences } from '#/lib/preferences'
import { cn } from '#/lib/utils'
import {
  ASSET_HELD_AT_MAX,
  ASSET_KINDS,
  ASSET_NAME_MAX,
  ASSET_NOTE_MAX,
  formatPercent,
  formatUnits,
  isAssetKind,
  KIND_INFO,
  parseDecimal,
  parseValueToCents,
  unitsValueCents,
  type AssetKind,
} from '@settlr/shared/assets'
import { formatMoney } from '@settlr/shared/format'
import type { Currency } from '@settlr/shared/schemas'
import type { FunctionArgs, FunctionReturnType } from 'convex/server'
import type { Id } from '@settlr/backend/convex/_generated/dataModel'
import { api } from '@settlr/backend/convex/_generated/api'

// Assets: each kind's look, and the dialogs that add one, edit it, set what
// it's worth, and put money in or take it out. The pages are (app)/assets.

export type Asset = FunctionReturnType<typeof api.assets.overview>['assets'][number]

const ASSET_STYLE: Record<AssetKind, { icon: LucideIcon; color: string }> = {
  cash: { icon: Banknote, color: 'var(--green)' },
  deposit: { icon: Hourglass, color: 'var(--teal)' },
  fund: { icon: ChartPie, color: 'var(--violet)' },
  stocks: { icon: ChartCandlestick, color: 'var(--blue)' },
  retirement: { icon: Umbrella, color: 'var(--rose)' },
  gold: { icon: Coins, color: 'var(--amber)' },
  property: { icon: House, color: 'var(--green)' },
  vehicle: { icon: Car, color: 'var(--blue)' },
  crypto: { icon: Bitcoin, color: 'var(--orange)' },
  valuables: { icon: Watch, color: 'var(--rose)' },
  other: { icon: Package, color: 'var(--gray)' },
}

export function assetStyle(kind: string) {
  return ASSET_STYLE[isAssetKind(kind) ? kind : 'other']
}

export function AssetIcon({ kind, className }: { kind: string; className?: string }) {
  const { icon: Icon, color } = assetStyle(kind)
  return (
    <IconTile style={labelTint(color)} className={className}>
      <Icon />
    </IconTile>
  )
}

/** "12.5 grams". */
export function unitsText(asset: Pick<Asset, 'kind' | 'units'>) {
  return asset.units === null
    ? null
    : `${formatUnits(asset.units)} ${asset.units === 1 ? unitName(asset.kind) : `${unitName(asset.kind)}s`}`
}

const unitName = (kind: AssetKind) => KIND_INFO[kind].unit ?? 'unit'

const assetId = (asset: { id: string }) => asset.id as Id<'assets'>
const cents = (value: number) => (value / 100).toFixed(2)
/** A price as it's typed back into a form: no trailing zeros, four decimals at most. */
const priceText = (price: number) => String(Number(price.toFixed(price < 1 ? 8 : 4)))

/** A number with what it's in after it: "12.5 grams", "7.1 % a year". */
function NumberInput({
  id,
  value,
  onChange,
  suffix,
  placeholder,
}: {
  id: string
  value: string
  onChange: (value: string) => void
  suffix: string
  placeholder?: string
}) {
  return (
    <InputGroup>
      <InputGroupInput
        id={id}
        inputMode="decimal"
        autoComplete="off"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="tabular-nums"
      />
      <InputGroupAddon align="inline-end">
        <InputGroupText>{suffix}</InputGroupText>
      </InputGroupAddon>
    </InputGroup>
  )
}

const two = 'grid items-start gap-3 sm:grid-cols-2'
const Optional = () => <span className="font-normal text-faint">optional</span>

/** Typed text that may be empty: undefined then, null when it isn't a number. */
function optional<T>(text: string, parse: (text: string) => T | null) {
  return text.trim() ? parse(text) : undefined
}

type Worth = Pick<
  FunctionArgs<typeof api.assets.create>,
  'currency' | 'date' | 'valueCents' | 'units' | 'unitPrice'
>
type Details = Omit<FunctionArgs<typeof api.assets.create>, keyof Worth>

/**
 * The form behind "Add asset" (given a `kind`) and "Edit" (given an
 * `asset`). It asks as little as each kind needs: a fixed deposit its
 * terms, something counted in units its units and price if you like, and
 * everything else what it's worth; the rest is under "More details".
 */
function AssetForm({
  kind: startKind,
  asset,
  currency: startCurrency,
  onBack,
  onDone,
}: {
  kind: AssetKind
  asset?: Asset
  /** What a new one starts in, rather than the default currency. */
  currency?: Currency
  onBack?: () => void
  onDone: () => void
}) {
  const create = useConvexMutation(api.assets.create)
  const update = useConvexMutation(api.assets.update)
  const [kind, setKind] = useState(startKind)
  const info = KIND_INFO[kind]
  const [name, setName] = useState(asset?.name ?? '')
  // The dialog only renders in the browser, so preferences can be read here.
  const [currency, setCurrency] = useState<Currency>(
    () => asset?.currency ?? startCurrency ?? readPreferences().defaultCurrency,
  )
  const [byUnits, setByUnits] = useState(asset ? asset.units !== null : false)
  const [value, setValue] = useState('')
  const [units, setUnits] = useState(asset?.units ? String(asset.units) : '')
  const [price, setPrice] = useState('')
  const [invested, setInvested] = useState(
    asset && asset.investedCents !== null ? cents(asset.investedCents) : '',
  )
  const [boughtOn, setBoughtOn] = useState(asset?.boughtOn ?? '')
  const [rate, setRate] = useState(asset?.ratePercent ? String(asset.ratePercent) : '')
  const [maturesOn, setMaturesOn] = useState(asset?.maturesOn ?? '')
  const [heldAt, setHeldAt] = useState(asset?.heldAt ?? '')
  const [note, setNote] = useState(asset?.note ?? '')
  const [more, setMore] = useState(Boolean(asset))
  const { run, pending, error, setError } = useAction(
    async (details: Details, worth: Worth, editedUnits?: number) => {
      if (asset) await update({ assetId: assetId(asset), ...details, units: editedUnits })
      else await create({ ...details, ...worth })
    },
    { success: asset ? 'Saved' : 'Asset added' },
  )

  const deposit = kind === 'deposit'
  const counted = asset ? asset.units !== null : byUnits && Boolean(info.unit)
  const unitCount = optional(units, parseDecimal)
  const unitPrice = optional(price, parseDecimal)

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault()
    const investedCents = optional(invested, parseValueToCents)
    const ratePercent = optional(rate, parseDecimal)
    const valueCents = counted || deposit ? undefined : optional(value, parseValueToCents)
    if (!name.trim()) return setError('Give it a name.')
    if (investedCents === null) return setError('Enter what you put in as an amount, like 12500.')
    if (ratePercent === null) return setError('Enter the yearly rate as a number, like 7.1.')
    if (counted && !unitCount) return setError(`Enter how many ${unitName(kind)}s you have.`)
    if (!asset) {
      if (counted && !unitPrice) return setError(`Enter the price of one ${unitName(kind)}.`)
      if (deposit && (investedCents === undefined || !boughtOn)) {
        return setError('Enter how much you deposited, and when it started.')
      }
      if (!counted && !deposit && valueCents == null) {
        return setError('Enter what it’s worth as an amount, like 12500.')
      }
    }
    const done = await run(
      {
        name,
        kind,
        investedCents,
        boughtOn: boughtOn || undefined,
        ratePercent: counted ? undefined : ratePercent,
        maturesOn: maturesOn || undefined,
        heldAt: heldAt || undefined,
        note: note || undefined,
      },
      {
        currency,
        date: localIsoDate(),
        valueCents: valueCents ?? undefined,
        units: counted ? (unitCount ?? undefined) : undefined,
        unitPrice: counted ? (unitPrice ?? undefined) : undefined,
      },
      unitCount ?? undefined,
    )
    if (done) onDone()
  }

  const currencyField = !asset && (
    <Field>
      <FieldLabel htmlFor="asset-currency">Currency</FieldLabel>
      <CurrencySelect id="asset-currency" value={currency} onChange={setCurrency} />
    </Field>
  )
  const withCurrency = cn(!asset && 'grid grid-cols-[1fr_6rem] gap-3')
  const investedField = (
    <Field>
      <FieldLabel htmlFor="asset-invested">
        {deposit ? 'Amount deposited' : 'What you put in'} {!deposit && <Optional />}
      </FieldLabel>
      <AmountInput id="asset-invested" value={invested} onChange={setInvested} currency={currency} />
    </Field>
  )
  const boughtField = (
    <Field>
      <FieldLabel htmlFor="asset-bought">
        {deposit ? 'Started on' : 'Got it on'} {!deposit && <Optional />}
      </FieldLabel>
      <DatePicker
        id="asset-bought"
        value={boughtOn}
        onChange={setBoughtOn}
        startYear={1950}
        yearsAhead={0}
        clearable={!deposit}
      />
    </Field>
  )
  const rateField = (
    <Field>
      <FieldLabel htmlFor="asset-rate">
        {deposit ? 'Interest rate' : 'Changes by itself'} <Optional />
      </FieldLabel>
      <NumberInput
        id="asset-rate"
        value={rate}
        onChange={setRate}
        suffix="% a year"
        placeholder={kind === 'vehicle' ? '-15' : '7.1'}
      />
      {!deposit && (
        <FieldDescription>
          {kind === 'vehicle'
            ? 'Below zero for something that loses value.'
            : 'Its value then moves daily without you updating it.'}
        </FieldDescription>
      )}
    </Field>
  )
  const maturesField = (
    <Field>
      <FieldLabel htmlFor="asset-matures">
        Matures on <Optional />
      </FieldLabel>
      <DatePicker
        id="asset-matures"
        value={maturesOn}
        onChange={setMaturesOn}
        yearsAhead={40}
        clearable
      />
    </Field>
  )

  return (
    <form noValidate onSubmit={onSubmit}>
      <FieldGroup className="gap-4">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="-mt-1 flex items-center gap-2.5 justify-self-start rounded-lg text-left text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ArrowLeft className="size-4 text-muted-foreground" aria-hidden="true" />
            <AssetIcon kind={kind} />
            {info.label}
            <span className="text-xs font-normal text-muted-foreground">Change</span>
          </button>
        )}
        <div className={cn(asset && two)}>
          <Field>
            <FieldLabel htmlFor="asset-name">Name</FieldLabel>
            <Input
              id="asset-name"
              value={name}
              maxLength={ASSET_NAME_MAX}
              placeholder={info.example}
              autoFocus
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          {asset && (
            <Field>
              <FieldLabel htmlFor="asset-kind">Kind</FieldLabel>
              <SelectField
                id="asset-kind"
                value={kind}
                onChange={setKind}
                options={ASSET_KINDS.map((k) => ({ value: k, label: KIND_INFO[k].label }))}
              />
            </Field>
          )}
        </div>

        {!asset && info.unit && (
          <Tabs
            value={byUnits ? 'units' : 'total'}
            onValueChange={(next) => setByUnits(next === 'units')}
          >
            <TabsList aria-label="How to enter its value">
              <TabsTrigger value="total">Total value</TabsTrigger>
              <TabsTrigger value="units">
                {unitName(kind).replace(/^./, (c) => c.toUpperCase())}s × price
              </TabsTrigger>
            </TabsList>
          </Tabs>
        )}

        {deposit && !asset ? (
          <>
            <div className={withCurrency}>
              {investedField}
              {currencyField}
            </div>
            <div className={two}>
              {boughtField}
              {rateField}
            </div>
            {maturesField}
            <FieldDescription className="-mt-1">
              Interest is added every quarter, up to the day it matures, so you never have to update
              it.
            </FieldDescription>
          </>
        ) : (
          <>
            {counted ? (
              <>
                <div className={cn(!asset && two)}>
                  <Field>
                    <FieldLabel htmlFor="asset-units">How many</FieldLabel>
                    <NumberInput
                      id="asset-units"
                      value={units}
                      onChange={setUnits}
                      suffix={`${unitName(kind)}s`}
                      placeholder="10"
                    />
                  </Field>
                  {!asset && (
                    <Field>
                      <FieldLabel htmlFor="asset-price">Price of one {unitName(kind)}</FieldLabel>
                      <AmountInput
                        id="asset-price"
                        value={price}
                        onChange={setPrice}
                        currency={currency}
                      />
                    </Field>
                  )}
                </div>
                {!asset && (
                  <div className="flex items-end justify-between gap-3">
                    <p className="text-sm text-muted-foreground" aria-live="polite">
                      Worth{' '}
                      <span className="font-medium text-foreground tabular-nums">
                        {formatMoney(
                          unitCount && unitPrice ? unitsValueCents(unitCount, unitPrice) : 0,
                          currency,
                        )}
                      </span>
                    </p>
                    <div className="w-24">{currencyField}</div>
                  </div>
                )}
              </>
            ) : (
              !asset && (
                <div className={withCurrency}>
                  <Field>
                    <FieldLabel htmlFor="asset-value">What it’s worth now</FieldLabel>
                    <AmountInput
                      id="asset-value"
                      value={value}
                      onChange={setValue}
                      currency={currency}
                    />
                  </Field>
                  {currencyField}
                </div>
              )
            )}
            <div className={two}>
              {investedField}
              {boughtField}
            </div>
            {!asset && (
              <FieldDescription className="-mt-2">
                With what you put in, you’ll see what it’s gained.
              </FieldDescription>
            )}
            {asset && !counted && (
              <div className={two}>
                {rateField}
                {maturesField}
              </div>
            )}
          </>
        )}

        {!asset && (
          <button
            type="button"
            aria-expanded={more}
            onClick={() => setMore((open) => !open)}
            className="flex items-center gap-1.5 self-start rounded-md text-ui font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronDown
              aria-hidden="true"
              className={cn('size-3.5 transition-transform duration-200', !more && '-rotate-90')}
            />
            More details
          </button>
        )}
        {more && (
          <>
            {!asset && !deposit && !counted && rateField}
            <Field>
              <FieldLabel htmlFor="asset-held">
                Held at <Optional />
              </FieldLabel>
              <Input
                id="asset-held"
                value={heldAt}
                maxLength={ASSET_HELD_AT_MAX}
                placeholder={info.heldAt ?? 'Home'}
                onChange={(e) => setHeldAt(e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="asset-note">
                Note <Optional />
              </FieldLabel>
              <Textarea
                id="asset-note"
                value={note}
                maxLength={ASSET_NOTE_MAX}
                rows={2}
                placeholder="Nominee, folio number, where the papers are"
                onChange={(e) => setNote(e.target.value)}
              />
            </Field>
          </>
        )}
        {error && <FieldError>{error}</FieldError>}
        <Button type="submit" disabled={pending} className="self-end">
          {pending && <Spinner />}
          {asset ? 'Save' : 'Add asset'}
        </Button>
      </FieldGroup>
    </form>
  )
}

/** Adding an asset: what kind it is, then only what that kind needs. */
function AddAssetSteps({ currency, onDone }: { currency?: Currency; onDone: () => void }) {
  const [kind, setKind] = useState<AssetKind | null>(null)
  if (kind) {
    return (
      <AssetForm kind={kind} currency={currency} onBack={() => setKind(null)} onDone={onDone} />
    )
  }
  return (
    <div className="grid grid-cols-2 gap-2" role="group" aria-label="What is it?">
      {ASSET_KINDS.map((k) => (
        <button
          key={k}
          type="button"
          onClick={() => setKind(k)}
          className="flex min-w-0 items-center gap-2.5 rounded-lg border bg-card px-2.5 py-2 text-left transition-colors duration-140 outline-none last:col-span-2 hover:border-primary/50 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
        >
          <AssetIcon kind={k} />
          <span className="grid min-w-0">
            <span className="truncate text-sm font-medium">{KIND_INFO[k].label}</span>
            <span className="truncate text-xs text-faint">{KIND_INFO[k].hint}</span>
          </span>
        </button>
      ))}
    </div>
  )
}

export function AddAsset({
  variant = 'default',
  currency,
}: {
  variant?: 'default' | 'outline'
  /** What it starts in: the one the page is showing. */
  currency?: Currency
}) {
  return (
    <FormDialog
      trigger={<Button variant={variant} />}
      label={
        <>
          <Plus />
          Add asset
        </>
      }
      title="Add an asset"
    >
      {(close) => <AddAssetSteps currency={currency} onDone={close} />}
    </FormDialog>
  )
}

export function EditAsset({ asset }: { asset: Asset }) {
  return (
    <FormDialog
      trigger={<Button variant="outline" />}
      label={
        <>
          <Pencil />
          Edit
        </>
      }
      title={`Edit ${asset.name}`}
    >
      {(close) => <AssetForm kind={asset.kind} asset={asset} onDone={close} />}
    </FormDialog>
  )
}

/** What an asset's value is typed as: its price when it's counted in units, else the total. */
function typedValue(asset: Asset) {
  return asset.unitPrice !== null ? priceText(asset.unitPrice) : cents(asset.valueCents)
}

/** The typed text as `setValues` takes it, or null when it isn't a number. */
function readValue(asset: Asset, text: string) {
  if (asset.unitPrice !== null) {
    const unitPrice = parseDecimal(text)
    return unitPrice === null ? null : { assetId: assetId(asset), unitPrice }
  }
  const valueCents = parseValueToCents(text)
  return valueCents === null ? null : { assetId: assetId(asset), valueCents }
}

/** Every asset's value in one list: change the ones that moved and save once. */
function UpdateValuesForm({ assets, onDone }: { assets: Array<Asset>; onDone: () => void }) {
  const save = useConvexMutation(api.assets.setValues)
  // As they were when it opened: only what you change is saved.
  const [rows] = useState(assets)
  const [typed, setTyped] = useState<Record<string, string>>({})
  const changed = rows.filter((a) => typed[a.id] !== undefined && typed[a.id] !== typedValue(a))
  const { run, pending, error, setError } = useAction(save, {
    success: changed.length === 1 ? 'Value updated' : `${changed.length} values updated`,
  })

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault()
    const values: FunctionArgs<typeof api.assets.setValues>['values'] = []
    for (const asset of changed) {
      const value = readValue(asset, typed[asset.id])
      if (!value) return setError(`Enter ${asset.name}’s value as an amount, like 12500.`)
      values.push(value)
    }
    if (await run({ date: localIsoDate(), values })) onDone()
  }

  return (
    <form noValidate onSubmit={onSubmit} className="grid gap-3.5">
      <ul className="grid gap-2.5">
        {rows.map((asset) => (
          <li key={asset.id} className="grid grid-cols-[minmax(0,1fr)_9rem] items-center gap-3 sm:grid-cols-[minmax(0,1fr)_11rem]">
            <label htmlFor={`value-${asset.id}`} className="flex min-w-0 items-center gap-2.5">
              <AssetIcon kind={asset.kind} />
              <span className="grid min-w-0">
                <span className="truncate text-sm font-medium">{asset.name}</span>
                <span className="truncate text-xs text-faint">
                  {asset.unitPrice !== null
                    ? `Per ${unitName(asset.kind)} · ${unitsText(asset)}`
                    : asset.ratePercent
                      ? `Moves ${formatPercent(asset.ratePercent)} a year by itself`
                      : KIND_INFO[asset.kind].label}
                </span>
              </span>
            </label>
            <AmountInput
              id={`value-${asset.id}`}
              value={typed[asset.id] ?? typedValue(asset)}
              onChange={(text) => setTyped((all) => ({ ...all, [asset.id]: text }))}
              currency={asset.currency}
            />
          </li>
        ))}
      </ul>
      {error && <FieldError>{error}</FieldError>}
      <div className="sticky -bottom-4 -mx-4 -mb-4 flex items-center justify-between gap-3 border-t bg-inherit px-4 py-3">
        <span className="text-xs text-muted-foreground">
          {changed.length ? `${changed.length} changed` : 'Change the ones that moved'}
        </span>
        <Button type="submit" disabled={pending || changed.length === 0}>
          {pending && <Spinner />}
          Save values
        </Button>
      </div>
    </form>
  )
}

/** The header button that updates every asset's value at once. */
export function UpdateValues({
  assets,
  size,
}: {
  assets: Array<Asset>
  size?: 'sm'
}) {
  // The ones that need you first; what moves by itself last.
  const rows = [...assets].sort((a, b) => Number(Boolean(a.ratePercent)) - Number(Boolean(b.ratePercent)))
  return (
    <FormDialog
      trigger={<Button variant="outline" size={size} />}
      label={
        <>
          <RefreshCw />
          Update values
        </>
      }
      title="Update values"
      description="What each is worth today."
    >
      {(close) => <UpdateValuesForm assets={rows} onDone={close} />}
    </FormDialog>
  )
}

function UpdateValueForm({ asset, onDone }: { asset: Asset; onDone: () => void }) {
  const save = useConvexMutation(api.assets.setValues)
  const [value, setValue] = useState(() => typedValue(asset))
  const [date, setDate] = useState(localIsoDate)
  const { run, pending, error, setError } = useAction(save, { success: 'Value updated' })
  const price = asset.unitPrice !== null && parseDecimal(value)

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault()
    const read = readValue(asset, value)
    if (!read) return setError('Enter it as an amount, like 12500.')
    if (await run({ date, values: [read] })) onDone()
  }

  return (
    <form noValidate onSubmit={onSubmit}>
      <FieldGroup className="gap-4">
        <div className={two}>
          <Field>
            <FieldLabel htmlFor="value-now">
              {asset.unitPrice !== null ? `Price of one ${unitName(asset.kind)}` : 'Worth'}
            </FieldLabel>
            <AmountInput id="value-now" value={value} onChange={setValue} currency={asset.currency} />
          </Field>
          <Field>
            <FieldLabel htmlFor="value-date">On</FieldLabel>
            <DatePicker id="value-date" value={date} onChange={setDate} startYear={1950} yearsAhead={0} />
          </Field>
        </div>
        <FieldDescription className="-mt-2">
          {price !== false && asset.units !== null
            ? `${unitsText(asset)} come to ${formatMoney(price ? unitsValueCents(asset.units, price) : 0, asset.currency)}.`
            : 'Pick an earlier day to fill in its history.'}
        </FieldDescription>
        {error && <FieldError>{error}</FieldError>}
        <Button type="submit" disabled={pending} className="self-end">
          {pending && <Spinner />}
          Save value
        </Button>
      </FieldGroup>
    </form>
  )
}

/** One asset's "Update value". */
export function UpdateValue({ asset }: { asset: Asset }) {
  return (
    <FormDialog
      trigger={<Button />}
      label={
        <>
          <RefreshCw />
          Update value
        </>
      }
      title={`What’s ${asset.name} worth?`}
    >
      {(close) => <UpdateValueForm asset={asset} onDone={close} />}
    </FormDialog>
  )
}

function MoveForm({ asset, onDone }: { asset: Asset; onDone: () => void }) {
  const move = useConvexMutation(api.assets.move)
  const [direction, setDirection] = useState<'in' | 'out'>('in')
  const [amount, setAmount] = useState('')
  const [units, setUnits] = useState('')
  const [date, setDate] = useState(localIsoDate)
  const { run, pending, error, setError } = useAction(move, {
    success: direction === 'in' ? 'Added' : 'Taken out',
  })
  const counted = asset.units !== null

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault()
    const amountCents = parseValueToCents(amount)
    if (!amountCents) return setError('Enter an amount, like 5000.')
    const count = counted ? parseDecimal(units) : undefined
    if (count === null) return setError(`Enter how many ${unitName(asset.kind)}s.`)
    const args = { assetId: assetId(asset), direction, amountCents, units: count, date }
    if (await run(args)) onDone()
  }

  return (
    <form noValidate onSubmit={onSubmit}>
      <FieldGroup className="gap-4">
        <Tabs value={direction} onValueChange={(next) => setDirection(next as 'in' | 'out')}>
          <TabsList aria-label="In or out">
            <TabsTrigger value="in">{counted ? 'Bought more' : 'Put in'}</TabsTrigger>
            <TabsTrigger value="out">{counted ? 'Sold some' : 'Took out'}</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className={two}>
          <Field>
            <FieldLabel htmlFor="move-amount">Amount</FieldLabel>
            <AmountInput id="move-amount" value={amount} onChange={setAmount} currency={asset.currency} />
          </Field>
          {counted && (
            <Field>
              <FieldLabel htmlFor="move-units">How many</FieldLabel>
              <NumberInput
                id="move-units"
                value={units}
                onChange={setUnits}
                suffix={`${unitName(asset.kind)}s`}
                placeholder="10"
              />
            </Field>
          )}
          <Field>
            <FieldLabel htmlFor="move-date">On</FieldLabel>
            <DatePicker id="move-date" value={date} onChange={setDate} yearsAhead={0} />
          </Field>
        </div>
        <FieldDescription className="-mt-2">
          Its value and what you’ve put in both change, so it doesn’t count as a gain or a loss.
        </FieldDescription>
        {error && <FieldError>{error}</FieldError>}
        <Button type="submit" disabled={pending} className="self-end">
          {pending && <Spinner />}
          Save
        </Button>
      </FieldGroup>
    </form>
  )
}

/** Money put in or taken out: a SIP, a contribution, selling a part. */
export function MoveMoney({ asset }: { asset: Asset }) {
  return (
    <FormDialog
      trigger={<Button variant="outline" />}
      label={
        <>
          <HandCoins />
          Add or withdraw
        </>
      }
      title={`Add to ${asset.name}, or take out`}
    >
      {(close) => <MoveForm asset={asset} onDone={close} />}
    </FormDialog>
  )
}

function SellForm({ asset, onDone }: { asset: Asset; onDone: () => void }) {
  const sell = useConvexMutation(api.assets.sell)
  const [amount, setAmount] = useState(() => cents(asset.valueCents))
  const [date, setDate] = useState(localIsoDate)
  const { run, pending, error, setError } = useAction(sell, { success: 'Marked as sold' })

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault()
    const amountCents = parseValueToCents(amount)
    if (amountCents === null) return setError('Enter what you got as an amount, like 12500.')
    if (await run({ assetId: assetId(asset), amountCents, date })) onDone()
  }

  return (
    <form noValidate onSubmit={onSubmit}>
      <FieldGroup className="gap-4">
        <div className={two}>
          <Field>
            <FieldLabel htmlFor="sell-amount">What you got</FieldLabel>
            <AmountInput id="sell-amount" value={amount} onChange={setAmount} currency={asset.currency} />
          </Field>
          <Field>
            <FieldLabel htmlFor="sell-date">On</FieldLabel>
            <DatePicker id="sell-date" value={date} onChange={setDate} startYear={1950} yearsAhead={0} />
          </Field>
        </div>
        {error && <FieldError>{error}</FieldError>}
        <Button type="submit" disabled={pending} className="self-end">
          {pending && <Spinner />}
          Mark as sold
        </Button>
      </FieldGroup>
    </form>
  )
}

/** Sold, matured or given away: it leaves the totals. */
export function SellAsset({ asset }: { asset: Asset }) {
  return (
    <FormDialog
      trigger={
        <Button variant="ghost" size="sm" className="justify-self-start text-muted-foreground" />
      }
      label={
        <>
          <HandCoins />
          {asset.kind === 'deposit' ? 'It matured, or I closed it' : 'Mark as sold'}
        </>
      }
      title={asset.kind === 'deposit' ? `Close ${asset.name}` : `Sold ${asset.name}?`}
      description="It leaves your total and stays in the list of what you’ve sold."
    >
      {(close) => <SellForm asset={asset} onDone={close} />}
    </FormDialog>
  )
}
