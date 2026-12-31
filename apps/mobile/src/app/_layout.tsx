import {
  BricolageGrotesque_600SemiBold,
  BricolageGrotesque_700Bold,
  BricolageGrotesque_800ExtraBold,
} from '@expo-google-fonts/bricolage-grotesque'
import {
  Manrope_500Medium,
  Manrope_600SemiBold,
  Manrope_700Bold,
  Manrope_800ExtraBold,
} from '@expo-google-fonts/manrope'
import { useFonts } from 'expo-font'
import { useLinkingURL } from 'expo-linking'
import { Stack, useRouter } from 'expo-router'
import * as SplashScreen from 'expo-splash-screen'
import { StatusBar } from 'expo-status-bar'
import * as SystemUI from 'expo-system-ui'
import { useEffect, useRef, useState } from 'react'
import { KeyboardProvider } from 'react-native-keyboard-controller'

import { ConvexAuthProvider } from '@/components/convex-auth'
import { LastSeenProvider } from '@/components/last-seen'
import { clearOverlays, DialogHost, ToastHost } from '@/components/overlay'
import { ProHost } from '@/components/pro'
import { authClient } from '@/lib/auth-client'
import { afterSignIn } from '@/lib/links'
import { loadFont } from '@/lib/fonts'
import { getPrefs, loadPrefs } from '@/lib/prefs'
import { useColors, useIsDark } from '@/theme'

SplashScreen.preventAutoHideAsync()

export default function RootLayout() {
  const colors = useColors()
  const isDark = useIsDark()
  const [fontsLoaded, fontError] = useFonts({
    Manrope_500Medium,
    Manrope_600SemiBold,
    Manrope_700Bold,
    Manrope_800ExtraBold,
    BricolageGrotesque_600SemiBold,
    BricolageGrotesque_700Bold,
    BricolageGrotesque_800ExtraBold,
  })
  const [prefsLoaded, setPrefsLoaded] = useState(false)
  useEffect(() => {
    loadPrefs()
      .then(() => loadFont(getPrefs().font))
      .catch(() => {})
      .finally(() => setPrefsLoaded(true))
  }, [])
  // The Expo plugin restores the last session from secure storage at once,
  // so this only waits on a first launch (or after signing out).
  const { data: session, isPending } = authClient.useSession()
  const signedIn = session != null
  const ready = (fontsLoaded || fontError !== null) && prefsLoaded && (signedIn || !isPending)

  // The window behind the screens, so transitions never flash white.
  useEffect(() => {
    SystemUI.setBackgroundColorAsync(colors.bg)
  }, [colors.bg])

  useEffect(() => {
    if (ready) SplashScreen.hideAsync()
  }, [ready])

  // What they say is about the account that was signed in.
  useEffect(() => {
    if (!signedIn) clearOverlays()
  }, [signedIn])

  // An invite or a bill opened while signed out: the guards below send you to
  // Welcome, so it's opened once you're in. Each link only counts once, or it
  // would be waiting for the next person to sign in too.
  const router = useRouter()
  const url = useLinkingURL()
  const seen = useRef<string | null>(null)
  const waiting = useRef<ReturnType<typeof afterSignIn>>(null)
  useEffect(() => {
    if (!ready) return
    if (url && url !== seen.current) {
      seen.current = url
      waiting.current = signedIn ? null : afterSignIn(url)
    }
    if (!signedIn || !waiting.current) return
    const href = waiting.current
    waiting.current = null
    // After the guards have let the signed-in screens in.
    setTimeout(() => router.push(href))
  }, [ready, router, signedIn, url])

  if (!ready) return null

  const sheet = { presentation: 'transparentModal', animation: 'none', contentStyle: { backgroundColor: 'transparent' } } as const
  // Full pages that come up like a sheet: <SheetPage> animates them, so
  // they spring up over the page below instead of Android's slow slide.
  const up = sheet

  return (
    // KeyboardProvider tracks the keyboard frame by frame, so inputs ride up
    // with it instead of jumping once it's open.
    <KeyboardProvider>
      <ConvexAuthProvider>
        <LastSeenProvider user={session?.user.id ?? null}>
          <StatusBar style={isDark ? 'light' : 'dark'} />
          {/* Signing in or out flips the guards, and the router moves to the
              first screen that's allowed: the tabs or Welcome. */}
          <Stack
            screenOptions={{
              headerShown: false,
              // The platform's own push: on Android 13+ the new page slides in
              // a tenth of the width and is fully visible in ~130ms, where
              // slide_from_right drags the whole width over 400ms.
              animation: 'default',
              contentStyle: { backgroundColor: colors.bg },
            }}
          >
            <Stack.Protected guard={signedIn}>
              <Stack.Screen name="(tabs)" />
              <Stack.Screen name="add" options={up} />
              <Stack.Screen name="settle" options={sheet} />
              <Stack.Screen name="settled" options={{ animation: 'fade' }} />
              <Stack.Screen name="groups/new" options={up} />
              <Stack.Screen name="groups/[groupId]/index" />
              <Stack.Screen name="groups/[groupId]/balances" />
              <Stack.Screen name="groups/[groupId]/trip" />
              <Stack.Screen name="groups/[groupId]/edit" />
              <Stack.Screen name="groups/[groupId]/insights" />
              <Stack.Screen name="groups/[groupId]/activity" />
              <Stack.Screen name="join/[token]" />
              <Stack.Screen name="groups/[groupId]/wrapped" />
              <Stack.Screen name="bill/new" options={up} />
              <Stack.Screen name="bill/[token]" />
              <Stack.Screen name="friends/new" options={sheet} />
              <Stack.Screen name="friends/[friendId]" />
              <Stack.Screen name="family/index" />
              <Stack.Screen name="family/new" options={sheet} />
              <Stack.Screen name="family/[memberId]" />
              <Stack.Screen name="cards/index" />
              <Stack.Screen name="cards/new" options={sheet} />
              <Stack.Screen name="cards/[cardId]" />
              <Stack.Screen name="banks/index" />
              <Stack.Screen name="banks/new" options={sheet} />
              <Stack.Screen name="banks/[bankId]" />
              <Stack.Screen name="expense" />
              <Stack.Screen name="receipt" options={{ animation: 'fade' }} />
              <Stack.Screen name="recurring" />
              <Stack.Screen name="recap" />
              <Stack.Screen name="inbox" />
              <Stack.Screen name="trash" />
              <Stack.Screen name="pro" />
              <Stack.Screen name="notifications" />
              <Stack.Screen name="profile" />
              <Stack.Screen name="appearance" />
              <Stack.Screen name="apps" />
              <Stack.Screen name="import" />
              <Stack.Screen name="budget" />
              <Stack.Screen name="assistant" />
              <Stack.Screen name="search" options={{ animation: 'fade' }} />
            </Stack.Protected>
            <Stack.Protected guard={!signedIn}>
              <Stack.Screen name="welcome" options={{ contentStyle: { backgroundColor: colors.hero } }} />
              <Stack.Screen name="sign-in" />
              <Stack.Screen name="verify" />
            </Stack.Protected>
          </Stack>
          {signedIn ? <ProHost /> : null}
          <ToastHost />
          <DialogHost />
        </LastSeenProvider>
      </ConvexAuthProvider>
    </KeyboardProvider>
  )
}
