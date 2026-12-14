import { afterEach, describe, expect, it, vi } from 'vitest'
import { type Filters, EMPTY_FILTERS, NO_BRAND, countActiveFilters, datePresets, filterChips, readFilters } from './filters'

afterEach(() => vi.useRealTimers())

const filters = (changes: Partial<Filters>) => ({ ...EMPTY_FILTERS, ...changes })

describe('readFilters', () => {
  it('reads every filter from the URL, lists as repeated keys', () => {
    const params = new URLSearchParams('type=OUT&from=2026-11-01&stock=negative&brand=IZUMI&brand=GOODYEAR&addedBy=u1')
    expect(readFilters(params)).toEqual(
      filters({ type: 'OUT', from: '2026-11-01', stock: 'negative', brand: ['IZUMI', 'GOODYEAR'], addedBy: ['u1'] }),
    )
  })

  it('gives the empty filters for an empty URL', () => {
    expect(readFilters(new URLSearchParams())).toEqual(EMPTY_FILTERS)
  })
})

describe('countActiveFilters', () => {
  it('counts a date range as one filter and each list value on its own', () => {
    expect(countActiveFilters(EMPTY_FILTERS)).toBe(0)
    expect(countActiveFilters(filters({ from: '2026-11-01', to: '2026-11-30' }))).toBe(1)
    expect(countActiveFilters(filters({ type: 'IN', brand: ['A', 'B'], category: ['TIRES'], addedBy: ['u1'] }))).toBe(5)
  })
})

describe('filterChips', () => {
  const labels = (f: Filters, options?: Parameters<typeof filterChips>[1]) => filterChips(f, options).map((chip) => chip.label)

  it('labels each active filter', () => {
    expect(
      labels(filters({ type: 'ADJUST', stock: 'out', checked: 'yes', transacted: 'no', added: '1', brand: [NO_BRAND, 'IZUMI'] })),
    ).toEqual([
      'Type: COUNT',
      'Stock: Out of stock',
      'Balance: Correct balance',
      'Last transaction: No transactions',
      'Added today',
      'Brand: No brand',
      'Brand: IZUMI',
    ])
  })

  it.each([
    [{ from: '2026-11-05', to: '2026-11-05' }, 'Date: 11/05/2026'],
    [{ from: '2026-11-01', to: '2026-11-30' }, 'Date: 11/01/2026 – 11/30/2026'],
    [{ from: '2026-11-01' }, 'Date: From 11/01/2026'],
    [{ to: '2026-11-30' }, 'Date: Until 11/30/2026'],
  ])('labels the dates %j', (dates, label) => {
    expect(labels(filters(dates))).toEqual([label])
  })

  it('names who added the items, or says "user" when the name is unknown', () => {
    expect(labels(filters({ addedBy: ['u1', 'u2'] }), { addedByNames: { u1: 'Ana' } })).toEqual(['Added by: Ana', 'Added by: user'])
  })

  it('removing a chip removes just that value', () => {
    const [, second] = filterChips(filters({ type: 'IN', brand: ['A', 'B'] })).slice(1)
    expect(second.without).toEqual(filters({ type: 'IN', brand: ['A'] }))
  })

  it('removing the date chip clears both dates', () => {
    const [chip] = filterChips(filters({ from: '2026-11-01', to: '2026-11-30' }))
    expect(chip.without).toEqual(EMPTY_FILTERS)
  })
})

describe('datePresets', () => {
  it('gives today, the last 7 days and this month in Manila time', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-30T17:00:00Z')) // Dec 1, 1 AM in Manila
    expect(datePresets()).toEqual([
      { label: 'Today', from: '2026-12-01', to: '2026-12-01' },
      { label: 'Last 7 days', from: '2026-11-25', to: '2026-12-01' },
      { label: 'This month', from: '2026-12-01', to: '2026-12-01' },
    ])
  })
})
