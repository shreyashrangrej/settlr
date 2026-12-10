'use client'

import { useEffect, useState } from 'react'
import dynamic from 'next/dynamic'
import { Search } from 'lucide-react'

import { Button } from '#/components/ui/button'

// Universal search shell: only the top-bar button and the global Ctrl/⌘+K
// shortcut live in the initial signed-in bundle. The command palette itself
// (plus its transitive `ExpenseDialog` import) is dynamically loaded on first
// open.

const LazySearchPaletteModal = dynamic(
  () => import('./search-palette-modal').then((m) => m.SearchPaletteModal),
  { ssr: false },
)

// Opening it from anywhere (the top bar's buttons).
const openers = new Set<() => void>()
export function openSearch() {
  for (const open of openers) open()
}

const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent)

/** The top bar's way in: a search box from `lg`, an icon button below. */
export function SearchButton() {
  const [mod, setMod] = useState('Ctrl')
  useEffect(() => setMod(isMac() ? '⌘' : 'Ctrl'), [])
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        aria-label="Search"
        onClick={openSearch}
        className="w-56 justify-start gap-2 font-normal text-faint max-lg:hidden xl:w-64"
      >
        <Search />
        <span className="flex-1 text-left">Search…</span>
        <kbd className="kbd">{mod} K</kbd>
      </Button>
      <Button variant="ghost" size="icon" aria-label="Search" onClick={openSearch} className="lg:hidden">
        <Search />
      </Button>
    </>
  )
}

/** The palette, mounted once by the app shell for a signed-in viewer. */
export function SearchPalette() {
  const [open, setOpen] = useState(false)
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    const show = () => {
      setMounted(true)
      setOpen(true)
    }
    openers.add(show)
    function onKey(event: KeyboardEvent) {
      if (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey) && !event.altKey) {
        event.preventDefault()
        setMounted(true)
        setOpen((current) => !current)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      openers.delete(show)
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  if (!mounted) return null
  return <LazySearchPaletteModal open={open} onOpenChange={setOpen} />
}
