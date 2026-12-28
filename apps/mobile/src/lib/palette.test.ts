import { expect, it } from 'vitest'

import { ACCENTS, fontStyle, paletteOf, TONES } from '../theme/palette'
import { dark, light } from '../theme/tokens'

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

it('is the Tally palette until something is picked', () => {
  expect(paletteOf(false, 'violet', 'cool')).toBe(light)
  expect(paletteOf(true, 'violet', 'cool')).toBe(dark)
  // The same object each time, or every screen would redraw.
  expect(paletteOf(true, 'rose', 'warm')).toBe(paletteOf(true, 'rose', 'warm'))
})

it('stays readable in every accent and tone', () => {
  for (const isDark of [false, true]) {
    for (const accent of ACCENTS) {
      for (const tone of TONES) {
        const c = paletteOf(isDark, accent, tone)
        const pairs = {
          'on accent': [c.onAccent, c.accent],
          'accent ink on soft': [c.accentInk, c.accentSoft],
          'accent ink on a card': [c.accentInk, c.surface],
          'on hero': [c.onHero, c.hero],
          'on ink': [c.onInk, c.ink],
          text: [c.text, c.bg],
          'muted on a chip': [c.muted, c.surface2],
          'faint on the page': [c.faint, c.bg],
          'faint on a card': [c.faint, c.surface],
          'owed on a card': [c.owed, c.surface],
          'owe on a card': [c.owe, c.surface],
        }
        for (const [name, [a, b]] of Object.entries(pairs)) {
          expect(contrast(a!, b!), `${name}, ${isDark ? 'dark' : 'light'} ${accent} ${tone}`).toBeGreaterThanOrEqual(4.5)
        }
      }
    }
  }
})

it('draws text in the chosen font at the same weight', () => {
  expect(fontStyle('Manrope_700Bold', 'manrope')).toEqual({ fontFamily: 'Manrope_700Bold' })
  expect(fontStyle('Manrope_700Bold', 'inter')).toEqual({ fontFamily: 'Inter_700Bold' })
  expect(fontStyle('BricolageGrotesque_800ExtraBold', 'figtree')).toEqual({ fontFamily: 'BricolageGrotesque_800ExtraBold' })
  expect(fontStyle('BricolageGrotesque_800ExtraBold', 'system')).toEqual({ fontFamily: undefined, fontWeight: '800' })
})
