import { describe, expect, test } from 'vitest'

import { categoryKey, categoryLook, guessCategory } from './category'

describe('categoryLook', () => {
  test('a built-in category shows its label, hue and icon', () => {
    expect(categoryLook({ category: 'subscriptions' })).toEqual({
      name: 'Subscriptions',
      hue: 'blue',
      icon: { builtIn: 'subscriptions' },
    })
  })

  test('a category from a newer version shows as Other instead of crashing', () => {
    expect(categoryLook({ category: 'pets-and-stuff' })).toEqual({
      name: 'Other',
      hue: 'gray',
      icon: { builtIn: 'other' },
    })
  })

  test('a custom category wins over the built-in one it keeps', () => {
    const customCategory = { id: 'k1', name: 'Pets', icon: 'paw-print', hue: 'amber' }
    expect(categoryLook({ category: 'other', customCategory })).toEqual({
      name: 'Pets',
      hue: 'amber',
      icon: { custom: 'paw-print' },
    })
    // A colour this version doesn't have falls back to gray.
    expect(categoryLook({ category: 'other', customCategory: { ...customCategory, hue: 'pink' } }).hue).toBe('gray')
    expect(categoryKey({ category: 'other', customCategory })).toBe('k1')
    expect(categoryKey({ category: 'food', customCategory: null })).toBe('food')
  })
})

describe('guessCategory', () => {
  test('knows the newer categories', () => {
    expect(guessCategory('March rent')).toBe('rent')
    expect(guessCategory('Netflix')).toBe('subscriptions')
    expect(guessCategory('Medicines')).toBe('health')
    expect(guessCategory('Udemy course')).toBe('education')
    expect(guessCategory('Birthday gift')).toBe('gifts')
    expect(guessCategory('New shoes')).toBe('shopping')
    // Hotels are still lodging, now that rent has its own.
    expect(guessCategory('Hotel, 2 nights')).toBe('lodging')
  })
})
