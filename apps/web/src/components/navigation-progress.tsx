'use client'

import { useEffect, useRef, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'

import { cn } from '#/lib/utils'

// Waits this long before showing the bar, so instant navigations (cached
// pages, prefetched links) don't flash it.
const SHOW_AFTER_MS = 100
// Stops waiting for the URL after this long (a navigation that failed).
const GIVE_UP_AFTER_MS = 10_000
// How often the bar creeps forward while loading.
const TRICKLE_MS = 250

// Next.js has no global "navigating" state, so the bar runs while either:
// - a navigation has started (a click on an in-app link, or
//   `startNavigation()`) and the URL hasn't changed yet, or
// - a page's loading skeleton is on screen (`<NavigationPending />`, in
//   `skeletons.tsx`): with a `loading.tsx` the URL changes at once and the
//   page streams in behind the skeleton, so that's still loading.
const store = {
  navigating: false,
  skeletons: 0,
  listeners: new Set<() => void>(),
  emit() {
    for (const listener of store.listeners) listener()
  },
}

/** Shows the bar for a navigation started in code (e.g. `router.push`). */
export function startNavigation() {
  store.navigating = true
  store.emit()
}

/** Whether another page is on its way, so nothing less urgent gets in between. */
export function isNavigating() {
  return store.navigating
}

/** `router.push`/`replace` that also shows the progress bar. */
export function useAppRouter() {
  const router = useRouter()
  return {
    ...router,
    push: (href: string, options?: { scroll?: boolean }) => {
      startNavigation()
      router.push(href, options)
    },
    replace: (href: string, options?: { scroll?: boolean }) => {
      startNavigation()
      router.replace(href, options)
    },
  }
}

/** Keeps the bar running while it's mounted (rendered by the skeletons). */
export function NavigationPending() {
  useEffect(() => {
    store.skeletons++
    store.emit()
    return () => {
      store.skeletons--
      store.emit()
    }
  }, [])
  return null
}

// A plain left click on a same-origin link to another page. By the time it
// gets here `next/link` has called `preventDefault()` on it, as it always
// does to navigate itself, so that says nothing.
function isInAppNavigation(event: MouseEvent) {
  if (event.button !== 0) return false
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false
  const anchor = (event.target as Element | null)?.closest('a')
  if (!anchor || anchor.target === '_blank' || anchor.hasAttribute('download')) return false
  const url = new URL(anchor.href, window.location.href)
  if (url.origin !== window.location.origin) return false
  return url.pathname + url.search !== window.location.pathname + window.location.search
}

const barTransform = (progress: number) => `translateX(${(progress - 1) * 100}%)`

type Bar = { state: 'idle' | 'loading' | 'done'; progress: number }

/**
 * A thin accent bar across the top of the window while the next page
 * loads: it jumps in, creeps towards the end in ever smaller steps, then
 * fills and fades out once the page is there.
 */
export function NavigationProgress() {
  const pathname = usePathname()
  const search = useSearchParams().toString()
  const [bar, setBar] = useState<Bar>({ state: 'idle', progress: 0 })
  const barRef = useRef(bar)
  barRef.current = bar
  const fillRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let show: ReturnType<typeof setTimeout> | undefined
    let giveUp: ReturnType<typeof setTimeout> | undefined
    let trickle: ReturnType<typeof setInterval> | undefined
    let hide: ReturnType<typeof setTimeout> | undefined
    let frame = 0

    const begin = () => {
      clearTimeout(hide)
      let progress = 0.12 + Math.random() * 0.1
      setBar((b) => (b.state === 'loading' ? b : { state: 'loading', progress }))
      clearInterval(trickle)
      // Each step covers a share of what's left, so it slows near the end
      // but never stops or reaches it. It moves the element itself, not
      // React state: a state update here makes React throw away the page
      // it's half-way through rendering behind the bar, so on a slow phone
      // the page started over on every step and could take many seconds.
      trickle = setInterval(() => {
        progress += (0.94 - progress) * (0.04 + Math.random() * 0.08)
        if (fillRef.current) fillRef.current.style.transform = barTransform(progress)
      }, TRICKLE_MS)
    }

    const finish = () => {
      clearTimeout(show)
      show = undefined
      clearInterval(trickle)
      if (barRef.current.state !== 'loading') return
      setBar({ state: 'done', progress: 1 })
      hide = setTimeout(() => setBar({ state: 'idle', progress: 0 }), 450)
    }

    // Changes come in bursts (the URL changes in the same commit that swaps
    // one skeleton for another), so settle them once per frame.
    const sync = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const busy = store.navigating || store.skeletons > 0
        if (!busy) return finish()
        if (barRef.current.state === 'loading' || show) return
        show = setTimeout(() => {
          show = undefined
          if (store.navigating || store.skeletons > 0) begin()
        }, SHOW_AFTER_MS)
      })
    }

    const onStart = () => {
      clearTimeout(giveUp)
      if (store.navigating) {
        giveUp = setTimeout(() => {
          store.navigating = false
          store.emit()
        }, GIVE_UP_AFTER_MS)
      }
      sync()
    }

    const onClick = (event: MouseEvent) => {
      if (isInAppNavigation(event)) startNavigation()
    }

    store.listeners.add(onStart)
    document.addEventListener('click', onClick)
    sync()
    return () => {
      store.listeners.delete(onStart)
      document.removeEventListener('click', onClick)
      clearTimeout(show)
      clearTimeout(giveUp)
      clearTimeout(hide)
      clearInterval(trickle)
      cancelAnimationFrame(frame)
    }
  }, [])

  // The URL changed: the navigation itself is done (a skeleton may still be
  // loading the page).
  useEffect(() => {
    if (!store.navigating) return
    store.navigating = false
    store.emit()
  }, [pathname, search])

  return (
    <div
      aria-hidden="true"
      data-slot="navigation-progress"
      data-state={bar.state}
      className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-[2.5px]"
    >
      <div
        ref={fillRef}
        className={cn(
          'relative h-full w-full bg-linear-to-r from-primary/40 via-primary/85 to-primary',
          'transition-[transform,opacity] ease-out-quint',
          bar.state === 'idle' && 'opacity-0 duration-0',
          bar.state === 'loading' && 'opacity-100 duration-500',
          bar.state === 'done' && 'opacity-0 duration-300 [transition-delay:0ms,180ms]',
        )}
        style={{ transform: barTransform(bar.progress) }}
      >
        {/* The glowing tip. */}
        <div className="absolute top-0 right-0 h-full w-24 shadow-[0_0_10px_var(--accent),0_0_4px_var(--accent)]" />
      </div>
    </div>
  )
}
