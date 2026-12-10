// Appearance: light/dark theme, accent colour, base tone, font, frame and motion, all stored
// per browser. Until the viewer picks a theme it follows the system setting,
// live. The `.dark` class on <html> drives both the CSS tokens in styles.css
// and Tailwind's `dark:` variant; `data-accent` swaps the accent (Gr8r
// Studio's choices, plus orange), `data-tone` swaps the neutrals (warm, the
// default, neutral or cool), `data-frame="plain"` makes the app frame match the page
// instead of taking the accent, `data-font` swaps the UI font and
// `data-motion="reduce"` turns animations off.

export const THEME_STORAGE_KEY = 'settlr:theme'
export const ACCENT_STORAGE_KEY = 'settlr:accent'
export const MOTION_STORAGE_KEY = 'settlr:motion'
export const FRAME_STORAGE_KEY = 'settlr:frame'
export const FONT_STORAGE_KEY = 'settlr:font'
export const TONE_STORAGE_KEY = 'settlr:tone'

export type Theme = 'light' | 'dark'
export type ThemeChoice = Theme | 'system'

/**
 * Gr8r's accents, with their light and dark values for the swatches (the
 * same values as `--acc-l`/`--acc-d` in styles.css). Indigo is the default.
 */
export const ACCENTS = [
  { value: 'indigo', label: 'Indigo', light: '#4a58d6', dark: '#939ef5' },
  { value: 'blue', label: 'Blue', light: '#2766cc', dark: '#79abf2' },
  { value: 'violet', label: 'Violet', light: '#7044cc', dark: '#b197f2' },
  { value: 'teal', label: 'Teal', light: '#13756f', dark: '#5cc6bb' },
  { value: 'rose', label: 'Rose', light: '#b8365f', dark: '#ef90b1' },
  { value: 'orange', label: 'Orange', light: '#b7501a', dark: '#f1a06c' },
  { value: 'graphite', label: 'Graphite', light: '#2f2e2a', dark: '#dcd9d2' },
] as const

export type Accent = (typeof ACCENTS)[number]['value']

/**
 * The base tones: the neutrals behind everything (`data-tone` in
 * styles.css). `light` and `dark` are each one's page colour, for the
 * swatches. Warm, Gr8r's paper and charcoal, is the default.
 */
export const TONES = [
  { value: 'warm', label: 'Warm', light: '#f1f0ec', dark: '#1c1c1b' },
  { value: 'neutral', label: 'Neutral', light: '#efefef', dark: '#1b1b1b' },
  { value: 'cool', label: 'Cool', light: '#edf0f4', dark: '#181b21' },
] as const

export type Tone = (typeof TONES)[number]['value']
const DEFAULT_TONE: Tone = 'warm'

/**
 * The UI fonts (`data-font` swaps `--font` in styles.css; Geist is bundled by
 * src/app/layout.tsx, and the Pro web fonts load on demand from `/fonts/*.css`
 * when selected or previewed by a Pro user). `family` is for drawing each
 * choice in its own font. Geist is the default.
 */
export const FONTS = [
  { value: 'geist', label: 'Geist', family: 'var(--font-geist)' },
  { value: 'inter', label: 'Inter', family: "'Inter', var(--font-system)" },
  { value: 'manrope', label: 'Manrope', family: "'Manrope', var(--font-system)" },
  { value: 'jakarta', label: 'Plus Jakarta Sans', family: "'Plus Jakarta Sans', var(--font-system)" },
  { value: 'dm-sans', label: 'DM Sans', family: "'DM Sans', var(--font-system)" },
  { value: 'figtree', label: 'Figtree', family: "'Figtree', var(--font-system)" },
  { value: 'plex', label: 'IBM Plex Sans', family: "'IBM Plex Sans', var(--font-system)" },
  { value: 'system', label: 'System', family: 'var(--font-system)' },
] as const

export type Font = (typeof FONTS)[number]['value']
const DEFAULT_FONT: Font = 'geist'
export const PRO_WEB_FONTS: ReadonlyArray<Font> = [
  'inter',
  'manrope',
  'jakarta',
  'dm-sans',
  'figtree',
  'plex',
]
export type Motion = 'system' | 'reduce'
/** The app frame (sidebar, top bar and rim): the accent tint, or the page's colour. */
export type Frame = 'tint' | 'plain'

const DEFAULT_ACCENT: Accent = 'indigo'

// Inlined into <head> by src/app/layout.tsx so the class and attributes are
// set before first paint. SSR can't know the viewer's choices, so without
// this the page would flash.
export const themeInitScript = `(function () {
  var root = document.documentElement;
  var media = window.matchMedia('(prefers-color-scheme: dark)');
  function read(key) {
    try {
      return localStorage.getItem(key);
    } catch (e) {
      return null;
    }
  }
  function apply() {
    var choice = read('${THEME_STORAGE_KEY}');
    root.classList.toggle('dark', choice ? choice === 'dark' : media.matches);
  }
  apply();
  if (media.addEventListener) media.addEventListener('change', apply);
  var accent = read('${ACCENT_STORAGE_KEY}');
  if (accent && accent !== '${DEFAULT_ACCENT}') root.setAttribute('data-accent', accent);
  if (read('${MOTION_STORAGE_KEY}') === 'reduce') root.setAttribute('data-motion', 'reduce');
  if (read('${FRAME_STORAGE_KEY}') === 'plain') root.setAttribute('data-frame', 'plain');
  var tone = read('${TONE_STORAGE_KEY}');
  if (${JSON.stringify(TONES.map((tone) => tone.value).filter((value) => value !== DEFAULT_TONE))}.indexOf(tone) >= 0) root.setAttribute('data-tone', tone);
  var font = read('${FONT_STORAGE_KEY}');
  if (${JSON.stringify(FONTS.map((font) => font.value).filter((value) => value !== DEFAULT_FONT))}.indexOf(font) >= 0) {
    root.setAttribute('data-font', font);
    if (${JSON.stringify(PRO_WEB_FONTS)}.indexOf(font) >= 0 && !document.querySelector('link[data-pro-font="' + font + '"]')) {
      var link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = '/fonts/' + font + '.css';
      link.setAttribute('data-pro-font', font);
      document.head.appendChild(link);
    }
  }
})();`

function read(key: string) {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key)
    else window.localStorage.setItem(key, value)
  } catch {
    // Storage can be unavailable (private mode, blocked site data); the
    // choice then lasts until the next reload.
  }
}

/** Whether animations should run: the system setting or the viewer's choice. */
export function prefersReducedMotion() {
  return (
    document.documentElement.dataset.motion === 'reduce' ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

/**
 * Runs a change to the page's colours inside a view transition, so the old
 * look cross-fades into the new one (styles.css sets its timing). Browsers
 * without view transitions, and reduced motion, just switch.
 */
function withViewTransition(change: () => void) {
  if (typeof document.startViewTransition !== 'function' || prefersReducedMotion()) {
    change()
    return
  }
  document.startViewTransition(change)
}

/** The theme on screen now. */
export function currentTheme(): Theme {
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light'
}

/** What the viewer picked: light, dark, or follow the system. */
export function readThemeChoice(): ThemeChoice {
  const stored = read(THEME_STORAGE_KEY)
  return stored === 'light' || stored === 'dark' ? stored : 'system'
}

/** Where a theme switch starts from, in viewport pixels. */
export type RevealOrigin = { x: number; y: number }

/**
 * The centre of the control an event came from (a button, menu item or
 * tab), for `applyTheme`'s wipe. Undefined when there's no element.
 */
export function originOf(event: Event | { target: EventTarget | null } | undefined) {
  const target = event?.target
  if (!(target instanceof Element)) return undefined
  const control = target.closest('button, [role="menuitem"], [role="tab"]') ?? target
  const box = control.getBoundingClientRect()
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 }
}

/**
 * Switches light/dark. From `origin` (the control pressed), the new theme
 * pours out of it in a growing circle, over the old one (Lucid Dungeon's
 * wipe); without one it cross-fades like the other appearance changes.
 */
export function applyTheme(choice: ThemeChoice, origin?: RevealOrigin) {
  const dark =
    choice === 'system'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : choice === 'dark'
  write(THEME_STORAGE_KEY, choice === 'system' ? null : choice)
  if (dark === (currentTheme() === 'dark')) return
  const change = () => document.documentElement.classList.toggle('dark', dark)
  if (origin) circleReveal(origin, change)
  else withViewTransition(change)
}

const REVEAL_TIMING: KeyframeAnimationOptions = {
  duration: 480,
  // Brisk start, gentle landing: one gesture rather than something drawn.
  easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
  pseudoElement: '::view-transition-new(root)',
}

/**
 * Applies `change` in a view transition whose new snapshot is clipped by a
 * circle growing from `origin` until it covers the furthest corner. Every
 * frame shows one finished theme or the other, never a blend of the two.
 * `data-reveal` on <html> switches the default cross-fade off for it
 * (styles.css). Unsupported browsers and reduced motion just switch.
 */
function circleReveal({ x, y }: RevealOrigin, change: () => void) {
  if (typeof document.startViewTransition !== 'function' || prefersReducedMotion()) {
    change()
    return
  }
  const root = document.documentElement
  root.dataset.reveal = ''
  const transition = document.startViewTransition(change)
  transition.ready
    .then(() => {
      const width = window.innerWidth
      const height = window.innerHeight
      const radius = Math.hypot(Math.max(x, width - x), Math.max(y, height - y))
      // In percentages of the snapshot rather than pixels: mobile browsers
      // can size the snapshot differently from the viewport (a collapsible
      // address bar), and percentages still land on the button. A circle's
      // percentage radius is of the box's diagonal over √2.
      const at = `${(x / width) * 100}% ${(y / height) * 100}%`
      const reach = (radius / (Math.hypot(width, height) / Math.SQRT2)) * 100
      root.animate(
        { clipPath: [`circle(0% at ${at})`, `circle(${reach}% at ${at})`] },
        REVEAL_TIMING,
      )
    })
    .catch(() => {})
  transition.finished.finally(() => delete root.dataset.reveal)
}

export function readAccent(): Accent {
  const stored = read(ACCENT_STORAGE_KEY)
  return ACCENTS.some((accent) => accent.value === stored) ? (stored as Accent) : DEFAULT_ACCENT
}

export function applyAccent(accent: Accent) {
  write(ACCENT_STORAGE_KEY, accent === DEFAULT_ACCENT ? null : accent)
  withViewTransition(() => {
    if (accent === DEFAULT_ACCENT) delete document.documentElement.dataset.accent
    else document.documentElement.dataset.accent = accent
  })
}

export function readFont(): Font {
  const stored = read(FONT_STORAGE_KEY)
  return FONTS.some((font) => font.value === stored) ? (stored as Font) : DEFAULT_FONT
}

/** Injects a self-hosted Pro font stylesheet into `<head>` once, on demand. */
export function loadProFont(font: Font) {
  if (!PRO_WEB_FONTS.includes(font) || typeof document === 'undefined') return
  if (document.querySelector(`link[data-pro-font="${font}"]`)) return
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.href = `/fonts/${font}.css`
  link.dataset.proFont = font
  document.head.appendChild(link)
}

export function applyFont(font: Font) {
  loadProFont(font)
  write(FONT_STORAGE_KEY, font === DEFAULT_FONT ? null : font)
  withViewTransition(() => {
    if (font === DEFAULT_FONT) delete document.documentElement.dataset.font
    else document.documentElement.dataset.font = font
  })
}

export function readTone(): Tone {
  const stored = read(TONE_STORAGE_KEY)
  return TONES.some((tone) => tone.value === stored) ? (stored as Tone) : DEFAULT_TONE
}

export function applyTone(tone: Tone) {
  write(TONE_STORAGE_KEY, tone === DEFAULT_TONE ? null : tone)
  withViewTransition(() => {
    if (tone === DEFAULT_TONE) delete document.documentElement.dataset.tone
    else document.documentElement.dataset.tone = tone
  })
}

export function readFrame(): Frame {
  return read(FRAME_STORAGE_KEY) === 'plain' ? 'plain' : 'tint'
}

export function applyFrame(frame: Frame) {
  write(FRAME_STORAGE_KEY, frame === 'plain' ? 'plain' : null)
  withViewTransition(() => {
    if (frame === 'plain') document.documentElement.dataset.frame = 'plain'
    else delete document.documentElement.dataset.frame
  })
}

export function readMotion(): Motion {
  return read(MOTION_STORAGE_KEY) === 'reduce' ? 'reduce' : 'system'
}

export function applyMotion(motion: Motion) {
  write(MOTION_STORAGE_KEY, motion === 'reduce' ? 'reduce' : null)
  if (motion === 'reduce') document.documentElement.dataset.motion = 'reduce'
  else delete document.documentElement.dataset.motion
}
