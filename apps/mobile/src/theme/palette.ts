import { dark, light, type Colors } from './tokens'

// Settlr Pro's appearance: another accent or base tone over the Tally
// tokens. Money's colours and the label hues never change.

export const ACCENTS = ['violet', 'blue', 'teal', 'rose', 'orange', 'ink'] as const
export type Accent = (typeof ACCENTS)[number]
export const TONES = ['cool', 'neutral', 'warm'] as const
export type Tone = (typeof TONES)[number]

export const ACCENT_NAMES: Record<Accent, string> = { violet: 'Violet', blue: 'Blue', teal: 'Teal', rose: 'Rose', orange: 'Orange', ink: 'Ink' }
export const TONE_NAMES: Record<Tone, string> = { cool: 'Cool', neutral: 'Neutral', warm: 'Warm' }

type AccentPart = Pick<Colors, 'accent' | 'onAccent' | 'accentSoft' | 'accentInk' | 'hero'>
const onLight = (accent: string, accentSoft: string, accentInk: string): AccentPart => ({ accent, onAccent: '#FFFFFF', accentSoft, accentInk, hero: accent })

const accents: Record<Exclude<Accent, 'violet'>, { light: AccentPart; dark: AccentPart }> = {
  blue: {
    light: onLight('#2766CC', '#E2ECFB', '#1D55B3'),
    dark: { accent: '#7FB0FF', onAccent: '#0B1830', accentSoft: '#182A4A', accentInk: '#A9CAFF', hero: '#17305C' },
  },
  teal: {
    light: onLight('#13756F', '#DAF0EE', '#0E5F5A'),
    dark: { accent: '#5FD0C7', onAccent: '#06201E', accentSoft: '#123532', accentInk: '#93E3DC', hero: '#0F3F3B' },
  },
  rose: {
    light: onLight('#B8365F', '#FBE3EA', '#9C2A4E'),
    dark: { accent: '#FF8FB0', onAccent: '#2E0B18', accentSoft: '#421C2A', accentInk: '#FFB6CB', hero: '#55203A' },
  },
  orange: {
    light: onLight('#B34A16', '#FCE7DB', '#97400F'),
    dark: { accent: '#FFA36B', onAccent: '#2B1204', accentSoft: '#42230F', accentInk: '#FFC29D', hero: '#57300F' },
  },
  ink: {
    light: onLight('#2E2E33', '#E4E4E9', '#232327'),
    dark: { accent: '#E4E4EA', onAccent: '#17171C', accentSoft: '#2F2F38', accentInk: '#F1F1F6', hero: '#2A2A33' },
  },
}

type TonePart = Pick<Colors, 'bg' | 'surface' | 'surface2' | 'surface3' | 'line' | 'divider' | 'text' | 'muted' | 'faint' | 'dim' | 'ink' | 'onInk' | 'key' | 'nav'>

const tones: Record<Exclude<Tone, 'cool'>, { light: TonePart; dark: TonePart }> = {
  neutral: {
    light: {
      bg: '#F4F4F4', surface: '#FFFFFF', surface2: '#ECECEC', surface3: '#E0E0E0', line: '#E6E6E6', divider: '#EEEEEE',
      text: '#141414', muted: '#575757', faint: '#666666', dim: '#9E9E9E', ink: '#141414', onInk: '#FFFFFF', key: '#ECECEC', nav: 'rgba(255,255,255,0.94)',
    },
    dark: {
      bg: '#101010', surface: '#1A1A1A', surface2: '#242424', surface3: '#303030', line: '#292929', divider: '#252525',
      text: '#F2F2F2', muted: '#AEAEAE', faint: '#949494', dim: '#616161', ink: '#F2F2F2', onInk: '#101010', key: '#212121', nav: 'rgba(36,36,36,0.96)',
    },
  },
  warm: {
    light: {
      bg: '#F5F3EE', surface: '#FFFFFF', surface2: '#EEEBE4', surface3: '#E3DFD6', line: '#E9E5DC', divider: '#F0EDE6',
      text: '#1A1814', muted: '#5B564B', faint: '#6A6559', dim: '#A19B8D', ink: '#1A1814', onInk: '#FFFFFF', key: '#EEEBE4', nav: 'rgba(255,255,255,0.94)',
    },
    dark: {
      bg: '#12110F', surface: '#1C1A17', surface2: '#27241F', surface3: '#332F29', line: '#2B2823', divider: '#27241F',
      text: '#F4F1EA', muted: '#B5AEA1', faint: '#9A9385', dim: '#67604F', ink: '#F4F1EA', onInk: '#12110F', key: '#24211C', nav: 'rgba(39,36,31,0.96)',
    },
  },
}

const made = new Map<string, Colors>()

/** The tokens for a theme, an accent and a tone; the same object every time, so nothing redraws for it. */
export function paletteOf(isDark: boolean, accent: Accent, tone: Tone): Colors {
  const mode = isDark ? 'dark' : 'light'
  const base = isDark ? dark : light
  if (accent === 'violet' && tone === 'cool') return base
  const key = `${mode} ${accent} ${tone}`
  const kept = made.get(key)
  if (kept) return kept
  const colors = { ...base, ...(tone === 'cool' ? {} : tones[tone][mode]), ...(accent === 'violet' ? {} : accents[accent][mode]) }
  made.set(key, colors)
  return colors
}

export const FONTS = ['manrope', 'inter', 'figtree', 'system'] as const
export type Font = (typeof FONTS)[number]
export const FONT_NAMES: Record<Font, string> = { manrope: 'Manrope', inter: 'Inter', figtree: 'Figtree', system: 'Phone’s' }

const PREFIX = { inter: 'Inter', figtree: 'Figtree' } as const

/**
 * How a family from `fonts` is drawn in the chosen font. Titles and big
 * figures stay in Bricolage, except in the phone's own font, which is for
 * people who need all of it to be theirs.
 */
export function fontStyle(family: string, font: Font): { fontFamily?: string; fontWeight?: '500' | '600' | '700' | '800' } {
  const text = /^Manrope_((\d)00\w+)$/.exec(family)
  if (font === 'system') return { fontFamily: undefined, fontWeight: (/_(\d00)/.exec(family)?.[1] ?? '600') as '600' }
  if (font === 'manrope' || !text) return { fontFamily: family }
  return { fontFamily: `${PREFIX[font]}_${text[1]}` }
}
