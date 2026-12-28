import { afterEach, describe, expect, it, vi } from 'vitest'
import { formatDate, formatDateWithTime, formatNumber, pluralize, todayInputValue } from './format'

afterEach(() => vi.useRealTimers())

describe('formatDate', () => {
  it('shows the calendar day as saved (UTC midnight), whatever the time zone', () => {
    expect(formatDate('2026-10-16T00:00:00.000Z')).toBe('10/16/2026')
    // 7 AM Oct 17 in Manila, but the saved day is still Oct 16.
    expect(formatDate('2026-10-16T23:00:00.000Z')).toBe('10/16/2026')
  })

  it('shows a dash when there is no date', () => {
    expect(formatDate(null)).toBe('—')
    expect(formatDate('')).toBe('—')
  })
})

describe('formatDateWithTime', () => {
  it('puts the time an entry was saved (Manila) beside its date', () => {
    expect(formatDateWithTime('2026-12-28T00:00:00.000Z', '2026-12-28T07:42:00.000Z')).toBe('12/28/2026 · 3:42 PM')
    // Back-dated: the date stays the one entered.
    expect(formatDateWithTime('2026-12-20T00:00:00.000Z', '2026-12-28T07:42:00.000Z')).toBe('12/20/2026 · 3:42 PM')
  })

  it('shows only the date when the time is not known, and a dash when there is no date', () => {
    expect(formatDateWithTime('2026-12-28T00:00:00.000Z', null)).toBe('12/28/2026')
    expect(formatDateWithTime(null, null)).toBe('—')
  })
})

describe('formatNumber', () => {
  it.each([
    [1234567, '1,234,567'],
    [-1500, '-1,500'],
    [0, '0'],
    [null, '0'],
    [undefined, '0'],
  ])('%s → %s', (value, text) => {
    expect(formatNumber(value)).toBe(text)
  })
})

describe('pluralize', () => {
  it.each([
    [1, '1 item'],
    [0, '0 items'],
    [1200, '1,200 items'],
  ])('%i → %s', (count, text) => {
    expect(pluralize(count, 'item')).toBe(text)
  })
})

describe('todayInputValue', () => {
  it("is today in Manila, even when it's still yesterday in UTC", () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-27T20:30:00Z')) // Nov 28, 4:30 AM in Manila
    expect(todayInputValue()).toBe('2026-11-28')
  })
})
