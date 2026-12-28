import { expect, it } from 'vitest'

import { byDate, findArgs, isFiltered, matching, NO_FIND, showLabel } from './find'

it('turns a sort into what the queries take', () => {
  expect(findArgs(NO_FIND)).toEqual({ q: '', category: 'all', paidBy: '', sort: 'date', order: 'desc' })
  expect(findArgs({ ...NO_FIND, sort: 'oldest' })).toMatchObject({ sort: 'date', order: 'asc' })
  expect(findArgs({ ...NO_FIND, sort: 'highest' })).toMatchObject({ sort: 'amount', order: 'desc' })
  expect(findArgs({ ...NO_FIND, sort: 'lowest', q: ' taxi ' })).toMatchObject({ q: 'taxi', sort: 'amount', order: 'asc' })
})

it('counts a search or a filter as filtered, but not a sort or spaces', () => {
  expect(isFiltered(NO_FIND)).toBe(false)
  expect(isFiltered({ ...NO_FIND, q: '  ', sort: 'highest' })).toBe(false)
  expect(isFiltered({ ...NO_FIND, category: 'food' })).toBe(true)
  expect(byDate({ ...NO_FIND, sort: 'lowest' })).toBe(false)
})

it('says how many it found', () => {
  expect(showLabel(undefined, false)).toBe('Looking…')
  expect(showLabel(0, false)).toBe('Nothing matches')
  expect(showLabel(1, false)).toBe('Show 1 expense')
  expect(showLabel(50, true)).toBe('Show 50+ expenses')
})

const vet = { id: 'c1', name: 'Vet' }
const items = [
  { description: 'Medicines', category: 'health', customCategory: null, tags: ['mum'], amountCents: 1450_00, currency: 'INR' },
  { description: 'Fruit', category: 'groceries', customCategory: null, tags: [], amountCents: 620_00, currency: 'INR' },
  { description: 'Cat’s check-up', category: 'other', customCategory: vet, tags: [], amountCents: 900_00, currency: 'INR' },
  { description: 'Eye check-up', category: 'health', customCategory: null, tags: [], amountCents: 700_00, currency: 'INR' },
  { description: 'Vitamins', category: 'health', customCategory: null, tags: [], amountCents: 20_00, currency: 'USD' },
]
const names = (found: Array<{ description: string }>) => found.map((e) => e.description)

it('finds in a list that’s already here, as the server would', () => {
  expect(names(matching(items, { ...NO_FIND, q: ' CHECK ' }))).toEqual(['Cat’s check-up', 'Eye check-up'])
  expect(names(matching(items, { ...NO_FIND, q: '#mum' }))).toEqual(['Medicines'])
  expect(names(matching(items, { ...NO_FIND, category: 'c1' }))).toEqual(['Cat’s check-up'])
  // One of your own isn't "Other".
  expect(matching(items, { ...NO_FIND, category: 'other' })).toEqual([])
  expect(names(matching(items, { ...NO_FIND, category: 'health', sort: 'lowest' }))).toEqual(['Vitamins', 'Eye check-up', 'Medicines'])
  expect(names(matching(items, { ...NO_FIND, sort: 'oldest' }))[0]).toBe('Vitamins')
  // The list it was given stays as it was.
  expect(items[0]?.description).toBe('Medicines')
})
