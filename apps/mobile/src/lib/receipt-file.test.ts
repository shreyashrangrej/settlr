import { expect, it } from 'vitest'

import { fileProblem, smallerSize } from './receipt-file'

it('takes photos and PDFs up to 10 MB', () => {
  expect(fileProblem({ type: 'image/jpeg', size: 2_000_000 })).toBeNull()
  expect(fileProblem({ type: 'application/pdf' })).toBeNull()
  expect(fileProblem({ type: 'text/html' })).toBe('Choose a photo or a PDF.')
  expect(fileProblem({ type: 'image/png', size: 11 * 1024 * 1024 })).toBe('Receipts can be up to 10 MB.')
})

it('makes a big photo smaller in the same shape', () => {
  expect(smallerSize(1000, 1000)).toBeNull()
  const small = smallerSize(4000, 3000)!
  expect(small.width * small.height).toBeLessThanOrEqual(4_010_000)
  expect(small.width / small.height).toBeCloseTo(4 / 3, 2)
})
