import { describe, expect, it } from 'vitest'

import { billArgs, billProblem } from './bill'

describe('billArgs', () => {
  it('turns typed items into cents, skipping blank rows', () => {
    expect(
      billArgs(
        [
          { name: ' Pizza ', amount: '450' },
          { name: '', amount: '' },
          { name: 'Beer', amount: '120.5' },
        ],
        '57',
      ),
    ).toEqual({
      items: [
        { name: 'Pizza', amountCents: 450_00 },
        { name: 'Beer', amountCents: 120_50 },
      ],
      extraCents: 57_00,
      totalCents: 627_50,
    })
  })
})

describe('billProblem', () => {
  const items = [{ name: 'Pizza', amount: '450' }]
  it('is null for a bill that can be shared', () => {
    expect(billProblem('Dinner', items, '')).toBeNull()
  })
  it('asks for a description, items, and a name and price on each', () => {
    expect(billProblem(' ', items, '')).toBe('Say what the bill was for.')
    expect(billProblem('Dinner', [{ name: '', amount: '' }], '')).toBe('Add at least one item.')
    expect(billProblem('Dinner', [{ name: 'Pizza', amount: '' }], '')).toBe('Give every item a name and a price.')
    expect(billProblem('Dinner', [{ name: '', amount: '20' }], '')).toBe('Give every item a name and a price.')
  })
  it('refuses tax and tip bigger than the items', () => {
    expect(billProblem('Dinner', items, '451')).toBe('Tax and tip can’t be more than the items come to.')
  })
})
