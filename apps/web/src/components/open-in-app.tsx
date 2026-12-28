'use client'

import { useEffect, useState } from 'react'
import { Smartphone } from 'lucide-react'

import { buttonVariants } from '#/components/ui/button'

/** On an Android phone, a way from an invite to the Settlr app, if it's installed. */
export function OpenInApp({ path }: { path: string }) {
  // The server can't tell the phone, so this shows once in the browser.
  const [android, setAndroid] = useState(false)
  useEffect(() => setAndroid(/Android/i.test(navigator.userAgent)), [])
  if (!android) return null
  return (
    <a href={`settlr:/${path}`} className={buttonVariants({ variant: 'outline' })}>
      <Smartphone />
      Open in the Settlr app
    </a>
  )
}
