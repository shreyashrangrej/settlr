import { useEffect, useState } from 'react'
import { AccessibilityInfo, useColorScheme } from 'react-native'

import { usePrefs } from '@/lib/prefs'

import { paletteOf } from './palette'
import type { Colors } from './tokens'

export * from './palette'
export * from './tokens'

/** Dark when the viewer picked it in Profile, or the phone is set to dark. */
export function useIsDark() {
  const scheme = useColorScheme()
  const { theme } = usePrefs()
  return theme === 'system' ? scheme === 'dark' : theme === 'dark'
}

export function useColors(): Colors {
  const { accent, tone } = usePrefs()
  return paletteOf(useIsDark(), accent, tone)
}

/** The other theme's colours, for what's drawn on `ink` (snackbars). */
export function useInkColors(): Colors {
  const { accent, tone } = usePrefs()
  return paletteOf(!useIsDark(), accent, tone)
}

/** Android's Remove animations, or the Reduce motion switch in Profile. */
export function useReduceMotion() {
  const { reduceMotion } = usePrefs()
  const [system, setSystem] = useState(false)
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setSystem)
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setSystem)
    return () => sub.remove()
  }, [])
  return reduceMotion || system
}
