import { expect, it } from 'vitest'

import { afterSignIn } from './links'

it('keeps an invite or a bill for after signing in, however it was opened', () => {
  expect(afterSignIn('https://settlr.entapex.com/join/0af3')).toBe('/join/0af3')
  expect(afterSignIn('settlr://join/0af3')).toBe('/join/0af3')
  expect(afterSignIn('exp://10.0.0.2:8081/--/bill/9c?x=1')).toBe('/bill/9c')
})

it('ignores every other link', () => {
  for (const url of ['settlr://', 'settlr://bill/new', 'https://settlr.entapex.com/dashboard', 'settlr://?cookie=a/join/']) {
    expect(afterSignIn(url)).toBeNull()
  }
})
