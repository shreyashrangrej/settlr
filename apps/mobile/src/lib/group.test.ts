import { describe, expect, it } from 'vitest'

import { activityLine, budgetIdeas, memberArgs, membersProblem, onLedger, type EditMember } from './group'

const me: EditMember = { key: 'a', id: 'a', name: 'Alice', friendId: undefined }

describe('editing a group', () => {
  it('leaves accounts alone unless they were changed', () => {
    expect(
      memberArgs([
        me,
        { key: 'b', id: 'b', name: ' Bob ', friendId: null },
        { key: 'new-1', name: 'Cara', friendId: 'f1' },
      ]),
    ).toEqual([{ id: 'a', name: 'Alice' }, { id: 'b', name: 'Bob', friendId: null }, { name: 'Cara', friendId: 'f1' }])
  })

  it('says what is wrong before asking the server', () => {
    const bob = { ...me, key: 'b', id: 'b', name: 'Bob' }
    expect(membersProblem('Goa', [me, bob])).toBeNull()
    expect(membersProblem(' ', [me, bob])).toBe('Give the group a name.')
    expect(membersProblem('Goa', [me])).toBe('A group needs at least two members.')
    expect(membersProblem('Goa', [me, { ...bob, name: '' }])).toBe('Every member needs a name.')
    expect(membersProblem('Goa', [me, { ...bob, name: 'alice ' }])).toBe('alice is in the group twice.')
  })

  it('keeps anyone on an expense or a payment', () => {
    const m = { id: 'b', name: 'Bob', linked: false, paidCents: 0, owedCents: 0 }
    expect(onLedger(m)).toBe(false)
    expect(onLedger({ ...m, owedCents: 5 })).toBe(true)
    expect(onLedger({ ...m, settledCents: -5 })).toBe(true)
  })
})

it('offers round budgets over what is spent', () => {
  expect(budgetIdeas(38_600_00)).toEqual([40_000_00, 45_000_00, 50_000_00, 60_000_00])
  expect(budgetIdeas(0)).toEqual([1_500_00, 2_000_00, 2_500_00, 3_500_00])
})

it('reads activity as a sentence', () => {
  expect(activityLine({ actorName: 'Priya', kind: 'expense_updated', description: 'Dinner (was 54)' })).toEqual({ who: 'Priya', verb: 'edited', what: 'Dinner (was 54)' })
  expect(activityLine({ actorName: 'Kabir', kind: 'member_joined', description: 'Joined the group' })).toEqual({ who: 'Kabir', verb: '', what: 'joined the group' })
  expect(activityLine({ actorName: 'Meera', kind: 'comment', description: 'On “Dinner”: yum' }).what).toBe('on “Dinner”: yum')
})
