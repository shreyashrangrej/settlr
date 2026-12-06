import { describe, expect, it } from 'vitest'

import { habitTarget, isTrip, nightsShares, startingSplit, tripHeadline } from './trip'

const trip = { startDate: '2026-12-10', endDate: '2026-12-13' }

describe('tripHeadline', () => {
  it('counts the days of a trip as it runs', () => {
    expect(tripHeadline(trip, '2026-12-10')).toBe('Day 1 of 4')
    expect(tripHeadline(trip, '2026-12-13')).toBe('Day 4 of 4')
  })
  it('counts down before it starts, and says when it’s over', () => {
    expect(tripHeadline(trip, '2026-12-07')).toBe('Starts in 3 days')
    expect(tripHeadline(trip, '2026-12-09')).toBe('Starts tomorrow')
    expect(tripHeadline(trip, '2026-12-14')).toBe('Trip over')
  })
})

describe('isTrip', () => {
  it('needs both a first and a last day', () => {
    expect(isTrip(trip)).toBe(true)
    expect(isTrip({ startDate: '2026-12-10', endDate: null })).toBe(false)
    expect(isTrip({ startDate: null, endDate: null })).toBe(false)
  })
})

describe('startingSplit', () => {
  const members = [
    { id: 'me' },
    { id: 'priya', from: '2026-12-11' },
    { id: 'rohan', to: '2026-12-11' },
  ]
  it('is everyone, paid by you, when nobody has stay dates', () => {
    expect(startingSplit([{ id: 'me' }, { id: 'priya' }], 'me', '2026-12-10')).toEqual({
      payer: 'me',
      mode: 'equal',
      included: ['me', 'priya'],
      inputs: {},
    })
  })
  it('is whoever was there that day on a trip', () => {
    expect(startingSplit(members, 'me', '2026-12-10').included).toEqual(['me', 'rohan'])
    expect(startingSplit(members, 'me', '2026-12-11').included).toEqual(['me', 'priya', 'rohan'])
    expect(startingSplit(members, 'me', '2026-12-12').included).toEqual(['me', 'priya'])
  })
})

describe('nightsShares', () => {
  it('counts each person’s nights from the trip and their own dates', () => {
    const members = [{ id: 'me' }, { id: 'priya', from: '2026-12-11' }, { id: 'rohan', to: '2026-12-11' }]
    expect(nightsShares(members, trip)).toEqual({ me: 3, priya: 2, rohan: 1 })
  })
  it('is null when nights can’t be told', () => {
    expect(nightsShares([{ id: 'me' }, { id: 'priya' }], { startDate: null, endDate: null })).toBeNull()
    expect(nightsShares([{ id: 'me' }], { startDate: '2026-12-10', endDate: '2026-12-10' })).toBeNull()
  })
})

describe('habitTarget', () => {
  it('names where an expense goes', () => {
    expect(habitTarget({ kind: 'personal' })).toBe('personal')
    expect(habitTarget({ kind: 'group', id: 'g1' })).toBe('group:g1')
    expect(habitTarget({ kind: 'friend', id: 'f1' })).toBe('friend:f1')
  })
})
