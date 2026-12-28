/**
 * Where a link opened while signed out leads once you've signed in: a
 * group's invite or a shared bill. Anything else (Google's way back, the app
 * itself) is null. Takes any form a phone hands over: https://…/join/x,
 * settlr://join/x, exp://…/--/join/x.
 */
export function afterSignIn(url: string): `/join/${string}` | `/bill/${string}` | null {
  const match = /\/(join|bill)\/([\w-]+)\/?(?:[?#].*)?$/.exec(url)
  if (!match || match[2] === 'new') return null
  return `/${match[1] as 'join' | 'bill'}/${match[2]!}`
}
