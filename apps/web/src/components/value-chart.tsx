'use client'

import { useId, useState } from 'react'

import { daysBetween, formatCompactMoney } from '@settlr/shared/assets'
import { formatDate, formatMoney } from '@settlr/shared/format'
import type { Currency } from '@settlr/shared/schemas'

export type ValuePoint = { date: string; valueCents: number }

/** A round step (1, 2 or 5 × 10ⁿ) that covers `span` in about three. */
function niceStep(span: number) {
  const rough = span / 3
  const size = 10 ** Math.floor(Math.log10(rough))
  return ([1, 2, 5, 10].find((n) => n * size >= rough) ?? 10) * size
}

/**
 * The axis: from zero, unless the values all sit well above it, where a
 * line from zero would look flat.
 */
function axis(values: Array<number>) {
  const max = Math.max(...values)
  const min = Math.min(...values)
  const from = min > max / 2 ? min : 0
  // A flat line still needs some height around it.
  const step = niceStep(Math.max(max - from, max * 0.05, 100))
  const low = Math.floor(from / step) * step
  const high = Math.max(Math.ceil(max / step) * step, low + step)
  const ticks: Array<number> = []
  for (let tick = low; tick <= high + step / 2; tick += step) ticks.push(tick)
  return { low, high, ticks }
}

/**
 * A value over time: one line in the accent, with the day and amount under
 * the pointer (or the arrow keys). The line is stretched to the card's
 * width; the text and dots are HTML over it, so they aren't.
 */
export function ValueChart({
  points,
  currency,
  label,
}: {
  /** Oldest first; at least two. */
  points: Array<ValuePoint>
  currency: Currency
  /** What the line is, for screen readers. */
  label: string
}) {
  const [active, setActive] = useState<number | null>(null)
  const gradient = useId()
  const first = points[0]
  const last = points[points.length - 1]
  const { low, high, ticks } = axis(points.map((p) => p.valueCents))
  const span = Math.max(daysBetween(first.date, last.date), 1)
  const x = (p: ValuePoint) => (daysBetween(first.date, p.date) / span) * 100
  const y = (cents: number) => 100 - ((cents - low) / (high - low)) * 100
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(p)} ${y(p.valueCents)}`).join('')
  const shown = active === null ? null : points[active]

  function nearest(event: React.PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    const at = ((event.clientX - box.left) / box.width) * 100
    let best = 0
    points.forEach((p, i) => {
      if (Math.abs(x(p) - at) < Math.abs(x(points[best]) - at)) best = i
    })
    setActive(best)
  }

  function onKeyDown(event: React.KeyboardEvent) {
    const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
    if (!step) return
    event.preventDefault()
    setActive((i) => Math.min(Math.max((i ?? points.length - 1) + step, 0), points.length - 1))
  }

  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2.5">
      <div className="relative my-2 w-13 text-right text-2xs text-faint tabular-nums" aria-hidden="true">
        {ticks.map((tick) => (
          <span
            key={tick}
            className="absolute right-0 -translate-y-1/2 whitespace-nowrap"
            style={{ top: `${y(tick)}%` }}
          >
            {formatCompactMoney(tick, currency)}
          </span>
        ))}
      </div>
      <div
        role="img"
        tabIndex={0}
        aria-label={`${label}: ${formatMoney(first.valueCents, currency)} on ${formatDate(first.date)}, ${formatMoney(last.valueCents, currency)} on ${formatDate(last.date)}`}
        className="relative my-2 h-44 touch-pan-y rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onPointerMove={nearest}
        onPointerDown={nearest}
        onPointerLeave={() => setActive(null)}
        onBlur={() => setActive(null)}
        onKeyDown={onKeyDown}
      >
        {ticks.map((tick) => (
          <span
            key={tick}
            className="absolute inset-x-0 border-t border-divider"
            style={{ top: `${y(tick)}%` }}
          />
        ))}
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="absolute inset-0 size-full overflow-visible text-chart-1"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="currentColor" stopOpacity="0.14" />
              <stop offset="1" stopColor="currentColor" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={`${line}L100 100L0 100Z`} fill={`url(#${gradient})`} />
          <path
            d={line}
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <Dot left={x(shown ?? last)} top={y((shown ?? last).valueCents)} />
        {shown && (
          <>
            <span
              className="pointer-events-none absolute inset-y-0 border-l border-dim"
              style={{ left: `${x(shown)}%` }}
            />
            <span
              className="popover-panel pointer-events-none absolute top-0 z-10 grid gap-0.5 rounded-lg px-2.5 py-1.5 whitespace-nowrap"
              // Beside the line, on whichever side has room.
              style={
                x(shown) > 50
                  ? { right: `calc(${100 - x(shown)}% + 0.625rem)` }
                  : { left: `calc(${x(shown)}% + 0.625rem)` }
              }
            >
              <span className="text-sm font-semibold tabular-nums">
                {formatMoney(shown.valueCents, currency)}
              </span>
              <span className="text-xs text-muted-foreground">{formatDate(shown.date)}</span>
            </span>
          </>
        )}
      </div>
      <div
        className="col-start-2 flex justify-between text-2xs text-faint tabular-nums"
        aria-hidden="true"
      >
        <span>{formatDate(first.date)}</span>
        <span>{formatDate(last.date)}</span>
      </div>
    </div>
  )
}

function Dot({ left, top }: { left: number; top: number }) {
  return (
    <span
      className="pointer-events-none absolute size-2.5 -translate-1/2 rounded-full border-2 border-card bg-chart-1"
      style={{ left: `${left}%`, top: `${top}%` }}
    />
  )
}
