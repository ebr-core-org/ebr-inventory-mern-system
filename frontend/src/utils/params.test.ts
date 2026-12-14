import { describe, expect, it } from 'vitest'
import { applyParamChanges } from './params'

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
