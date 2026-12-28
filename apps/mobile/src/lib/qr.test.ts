import { upiLink } from '@settlr/shared/upi'
import { create } from 'qrcode'
import { expect, it } from 'vitest'

import { qrPath } from './qr'

const link = upiLink({ upiId: 'dev.patel@okbank', name: 'Dev Patel', amountCents: 1500_50 })

it('fills in who, how much and in what, for any UPI app', () => {
  expect(link).toBe('upi://pay?pa=dev.patel%40okbank&pn=Dev%20Patel&am=1500.50&cu=INR&tn=Settlr%20settle-up')
})

it('draws every dark square of the code, and only those', () => {
  const { size, path } = qrPath(link)
  const drawn = new Set<string>()
  for (const [, x, y, w] of path.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
    for (let i = 0; i < Number(w); i++) drawn.add(`${Number(x) + i},${y}`)
  }
  const { modules } = create(link, { errorCorrectionLevel: 'M' })
  expect(size).toBe(modules.size)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) expect(drawn.has(`${x},${y}`)).toBe(Boolean(modules.get(y, x)))
  }
})
