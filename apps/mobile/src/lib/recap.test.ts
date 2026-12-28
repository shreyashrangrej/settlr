import { expect, it } from 'vitest'

import { monthChange, trashState } from './recap'

it('compares a month with the one before', () => {
  expect(monthChange(30_240_00, 34_610_00)).toBe(-13)
  expect(monthChange(200, 100)).toBe(100)
  expect(monthChange(0, 100)).toBe(-100)
  expect(monthChange(100, 0)).toBeNull()
})

it('restores for 7 days on Free, and says when only Pro still can', () => {
  const day = 86_400_000
  const row = { deletedAt: 0, restorableUntil: 7 * day, expiresAt: 30 * day }
  expect(trashState(row, 6 * day)).toBe('restorable')
  expect(trashState(row, 8 * day)).toBe('pro')
  expect(trashState(row, 31 * day)).toBe('gone')
})
