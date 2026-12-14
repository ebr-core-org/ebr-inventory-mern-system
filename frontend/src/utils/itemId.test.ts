import { describe, expect, it } from 'vitest'
import { isCompleteItemId, parseItemId } from './itemId'

describe('parseItemId (same rules as the backend)', () => {
  it.each([
    ['12', 'ITM-00012'],
    ['00012', 'ITM-00012'],
    ['itm-12', 'ITM-00012'],
    [' ITM 12 ', 'ITM-00012'],
    ['ITM-123456', 'ITM-123456'],
  ])('%j → %s', (text, id) => {
    expect(parseItemId(text)).toBe(id)
  })

  it.each(['', '0', 'ITM-0', 'abc', '12a', 'ITM--12', '1234567890'])('%j is not an item ID', (text) => {
    expect(parseItemId(text)).toBe('')
  })
})

describe('isCompleteItemId', () => {
  it.each([
    ['ITM-00012', true],
    ['00012', true],
    ['itm 12345', true],
    ['12', false], // could still become 123
    ['ITM-1234', false],
    ['tire', false],
  ])('%j → %s', (text, complete) => {
    expect(isCompleteItemId(text)).toBe(complete)
  })
})
