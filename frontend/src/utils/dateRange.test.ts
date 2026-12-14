import { describe, expect, it } from 'vitest'
import { type DateRange, isBackwards, isValidRange, rangePeriod } from './dateRange'

describe('isBackwards', () => {
  it('is true only when both dates are set and From is after To', () => {
    expect(isBackwards('2026-11-20', '2026-11-10')).toBe(true)
    expect(isBackwards('2026-11-10', '2026-11-20')).toBe(false)
    expect(isBackwards('2026-11-10', '2026-11-10')).toBe(false)
    expect(isBackwards('2026-11-20', '')).toBe(false)
  })

  it('compares across months and years', () => {
    expect(isBackwards('2026-12-01', '2026-11-30')).toBe(true)
    expect(isBackwards('2025-12-31', '2026-01-01')).toBe(false)
  })
})

describe('isValidRange', () => {
  it.each<[DateRange, boolean]>([
    [{ mode: 'day', from: '2026-11-20', to: '' }, true],
    [{ mode: 'day', from: '', to: '2026-11-20' }, false],
    [{ mode: 'range', from: '2026-11-01', to: '2026-11-20' }, true],
    [{ mode: 'range', from: '2026-11-01', to: '' }, false],
    [{ mode: 'range', from: '2026-11-20', to: '2026-11-01' }, false],
  ])('%j → %s', (period, valid) => {
    expect(isValidRange(period)).toBe(valid)
  })
})

describe('rangePeriod', () => {
  it('asks for From to From for a single day, ignoring a leftover To', () => {
    expect(rangePeriod({ mode: 'day', from: '2026-11-20', to: '2026-11-25' })).toEqual({ from: '2026-11-20', to: '2026-11-20' })
  })

  it('asks for From to To for a range', () => {
    expect(rangePeriod({ mode: 'range', from: '2026-11-01', to: '2026-11-20' })).toEqual({ from: '2026-11-01', to: '2026-11-20' })
  })
})
