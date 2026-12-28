import { Figtree_500Medium } from '@expo-google-fonts/figtree/500Medium'
import { Figtree_600SemiBold } from '@expo-google-fonts/figtree/600SemiBold'
import { Figtree_700Bold } from '@expo-google-fonts/figtree/700Bold'
import { Figtree_800ExtraBold } from '@expo-google-fonts/figtree/800ExtraBold'
import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium'
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold'
import { Inter_700Bold } from '@expo-google-fonts/inter/700Bold'
import { Inter_800ExtraBold } from '@expo-google-fonts/inter/800ExtraBold'
import * as Fonts from 'expo-font'

import type { Font } from '@/theme/palette'

const FILES = {
  inter: { Inter_500Medium, Inter_600SemiBold, Inter_700Bold, Inter_800ExtraBold },
  figtree: { Figtree_500Medium, Figtree_600SemiBold, Figtree_700Bold, Figtree_800ExtraBold },
}

/** Makes a picked font ready to draw with. Manrope always is, and the phone's own needs nothing. */
export async function loadFont(font: Font) {
  if (font === 'inter' || font === 'figtree') await Fonts.loadAsync(FILES[font])
}
