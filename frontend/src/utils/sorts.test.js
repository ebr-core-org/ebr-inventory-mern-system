import { describe, expect, it } from 'vitest'
import { DAILY_REPORT_SORTS, ITEM_SORTS, TRANSACTION_SORTS, readSort } from './sorts'

describe('readSort', () => {
  const params = (query) => new URLSearchParams(query)

  it('reads a known sort from the URL', () => {
    expect(readSort(params('sort=brand'), ITEM_SORTS)).toBe('brand')
  })

  it("falls back to the page's default for a missing or unknown sort", () => {
    expect(readSort(params(''), ITEM_SORTS)).toBe('')
    expect(readSort(params('sort=price'), ITEM_SORTS)).toBe('')
    expect(readSort(params('sort=category'), ITEM_SORTS)).toBe('') // a Daily Report sort only
    expect(readSort(params('sort=category'), DAILY_REPORT_SORTS)).toBe('category')
  })

  it("names each page's default order", () => {
    expect(TRANSACTION_SORTS[0]).toEqual({ value: '', label: 'Recent activity' })
    expect(ITEM_SORTS[0]).toEqual({ value: '', label: 'Item ID' })
  })
})
