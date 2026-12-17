import { startTransition, useEffect, useState } from 'react'

/** The viewer's own date, not UTC: "today" is wherever they are. Browser only. */
export function localIsoDate() {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/**
 * Today where the viewer is. It starts as the server's date (UTC), so the
 * page hydrates with what was prefetched, then moves to theirs if it's
 * another day. A transition keeps the page in view while that loads.
 */
export function useLocalToday(serverToday: string) {
  const [today, setToday] = useState(serverToday)
  useEffect(() => {
    startTransition(() => setToday(localIsoDate()))
  }, [serverToday])
  return today
}
