import { CURRENCIES, type Currency } from '@settlr/shared/schemas'
import * as SecureStore from 'expo-secure-store'
import { useSyncExternalStore } from 'react'

import { parseRecentSearches } from '@/lib/search'
import { ACCENTS, FONTS, TONES, type Accent, type Font, type Tone } from '@/theme/palette'

// Settings that only this phone needs (the web keeps the same ones in
// localStorage): appearance, default currency, haptics, motion, and where
// the last expense went, and recent searches. Kept in secure storage as one JSON value and loaded
// once at start-up, before the splash screen hides.

export type ThemeChoice = 'system' | 'light' | 'dark'

/** Where an expense goes: just you, a friend's ledger or a group. */
export type Target =
  | { kind: 'personal' }
  | { kind: 'friend'; id: string }
  | { kind: 'group'; id: string }

export type Prefs = {
  theme: ThemeChoice
  /** Settlr Pro: the accent, the base tone and the font. */
  accent: Accent
  tone: Tone
  font: Font
  currency: Currency
  haptics: boolean
  reduceMotion: boolean
  lastTarget: Target
  /** What was searched for lately, newest first (lib/search.ts). */
  recentSearches: Array<string>
}

export const DEFAULT_PREFS: Prefs = {
  theme: 'system',
  accent: 'violet',
  tone: 'cool',
  font: 'manrope',
  currency: 'INR',
  haptics: true,
  reduceMotion: false,
  lastTarget: { kind: 'personal' },
  recentSearches: [],
}

const KEY = 'settlr_prefs'

const oneOf = <T extends string>(all: ReadonlyArray<T>, value: unknown, otherwise: T) => (all.includes(value as T) ? (value as T) : otherwise)

let prefs: Prefs = DEFAULT_PREFS
const listeners = new Set<() => void>()

/** Reads a stored value, keeping only fields that still make sense. */
export function parsePrefs(raw: string | null): Prefs {
  if (!raw) return DEFAULT_PREFS
  try {
    const value = JSON.parse(raw) as Partial<Prefs>
    const target = value.lastTarget
    return {
      theme: value.theme === 'light' || value.theme === 'dark' ? value.theme : 'system',
      accent: oneOf(ACCENTS, value.accent, 'violet'),
      tone: oneOf(TONES, value.tone, 'cool'),
      font: oneOf(FONTS, value.font, 'manrope'),
      currency: CURRENCIES.includes(value.currency as Currency)
        ? (value.currency as Currency)
        : DEFAULT_PREFS.currency,
      haptics: value.haptics !== false,
      reduceMotion: value.reduceMotion === true,
      lastTarget:
        target &&
        (target.kind === 'personal' ||
          ((target.kind === 'friend' || target.kind === 'group') && typeof target.id === 'string'))
          ? target
          : DEFAULT_PREFS.lastTarget,
      recentSearches: parseRecentSearches(value.recentSearches),
    }
  } catch {
    return DEFAULT_PREFS
  }
}

export async function loadPrefs() {
  try {
    prefs = parsePrefs(await SecureStore.getItemAsync(KEY))
  } catch {
    prefs = DEFAULT_PREFS
  }
  listeners.forEach((l) => l())
}

export function getPrefs() {
  return prefs
}

export function setPrefs(patch: Partial<Prefs>) {
  prefs = { ...prefs, ...patch }
  listeners.forEach((l) => l())
  try {
    SecureStore.setItemAsync(KEY, JSON.stringify(prefs)).catch(() => {})
  } catch {
    // No secure storage (the web build the tests use): kept for this session.
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function usePrefs(): Prefs {
  return useSyncExternalStore(subscribe, getPrefs, getPrefs)
}
