import { describe, expect, it } from 'vitest'
import { applyParamChanges, readDay } from './params'

const apply = (query: string, changes: Parameters<typeof applyParamChanges>[1]) => applyParamChanges(new URLSearchParams(query), changes).toString()

describe('applyParamChanges (list pages keep their filters in the URL)', () => {
  it('sets a value', () => {
    expect(apply('', { type: 'IN' })).toBe('type=IN')
  })

  it('replaces a value, keeping the other keys in their order', () => {
    expect(apply('search=tube&type=IN&page=2', { type: 'OUT' })).toBe('search=tube&page=2&type=OUT')
  })

  it('writes a list as repeated keys', () => {
    expect(apply('brand=OLD', { brand: ['IZUMI', 'GOODYEAR'] })).toBe('brand=IZUMI&brand=GOODYEAR')
  })

  it.each([[''], [null], [undefined], [[]]])('removes the key for %j', (empty) => {
    expect(apply('type=IN&page=2', { type: empty })).toBe('page=2')
  })

  it('drops empty values inside a list', () => {
    // A null that slipped into a list (the type doesn't allow it; the code still copes).
    expect(apply('', { brand: ['A', '', null, 'B'] as string[] })).toBe('brand=A&brand=B')
  })

  it('applies several changes at once', () => {
    expect(apply('page=3&type=IN', { page: '', search: 'tire', category: ['TIRES'] })).toBe('type=IN&search=tire&category=TIRES')
  })

  it('leaves the current params untouched', () => {
    const prev = new URLSearchParams('type=IN')
    applyParamChanges(prev, { type: 'OUT' })
    expect(prev.toString()).toBe('type=IN')
  })
})

describe('readDay', () => {
  const read = (query: string) => readDay(new URLSearchParams(query), 'date')

  it('reads a calendar day', () => {
    expect(read('date=2026-11-20')).toBe('2026-11-20')
    expect(read('date=2028-02-29')).toBe('2028-02-29')
  })

  it.each(['', 'date=', 'date=abc', 'date=2026-11', 'date=2026-13-01', 'date=2026-02-31', 'date=11/20/2026'])('gives null for "%s"', (query) => {
    expect(read(query)).toBeNull()
  })
})
