import { expect, it } from 'vitest'

import { MAX_ZOOM, pinch, settle } from './zoom'

const frame = { width: 400, height: 800 }

it('zooms with the fingers, within limits', () => {
  expect(pinch({ scale: 1, x: 10, y: 0 }, 2)).toEqual({ scale: 2, x: 20, y: 0 })
  expect(pinch({ scale: 4, x: 0, y: 0 }, 3).scale).toBe(MAX_ZOOM)
})

it('springs back to fit, and never leaves the photo off the screen', () => {
  expect(settle({ scale: 0.8, x: 50, y: 50 }, frame)).toEqual({ scale: 1, x: 0, y: 0 })
  expect(settle({ scale: 2, x: 900, y: -900 }, frame)).toEqual({ scale: 2, x: 200, y: -400 })
})
