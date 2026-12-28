import { expect, it } from 'vitest'

import { addTags, cleanTag, MAX_TAGS } from './tags'

it('cleans a tag the way it is saved', () => {
  expect(cleanTag('  #Goa Trip ')).toBe('goa-trip')
  expect(cleanTag('#')).toBe('')
  expect(cleanTag('x'.repeat(40))).toHaveLength(24)
})

it('adds several at once, each only once, up to the most allowed', () => {
  expect(addTags(['work'], 'Goa Trip, #work,, beach')).toEqual(['work', 'goa-trip', 'beach'])
  expect(addTags([], 'a,b,c,d,e,f')).toHaveLength(MAX_TAGS)
})
