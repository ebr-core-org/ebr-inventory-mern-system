import { useState } from 'react'
import SegmentedControl, { type SegmentedOption } from '../ui/SegmentedControl'
import type { ItemFacets, YesNoCounts } from '../../api/types'
import { getItemFacets } from '../../api/items'
import { formatNumber } from '../../utils/format'
import {
  CHECKED_OPTIONS,
  EMPTY_FILTERS,
  LIST_FILTERS,
  STOCK_OPTIONS,
  TRANSACTED_OPTIONS,
  countActiveFilters,
  type Filters,
} from '../../utils/filters'
import FilterPopover from './FilterPopover'
import { ChecklistSection, DateRangeSection } from './FilterSections'
import dotIn from '../../assets/icons/dot-in.svg'
import dotOut from '../../assets/icons/dot-out.svg'
import dotReserve from '../../assets/icons/dot-reserve.svg'
import dotAdjust from '../../assets/icons/dot-adjust.svg'

const TYPE_OPTIONS: SegmentedOption<string>[] = [
  { value: '', label: 'All' },
  { value: 'IN', label: 'IN', icon: dotIn, tone: 'in' },
  { value: 'OUT', label: 'OUT', icon: dotOut, tone: 'out' },
  { value: 'RESERVE', label: 'RESERVE', icon: dotReserve, tone: 'reserve' },
  { value: 'ADJUST', label: 'COUNT', icon: dotAdjust, tone: 'adjust' },
]

// The Added by choices. With "Added today" on: today's counts, and only users who added items
// today (plus any already picked).
function addedByOptions(users: ItemFacets['addedBy'] | undefined, draft: Filters) {
  if (!users || draft.added !== 'today') return users
  return users
    .filter((user) => user.todayCount > 0 || draft.addedBy.includes(user.value))
    .map((user) => ({ ...user, count: user.todayCount }))
}

// The item filter of the Transactions and Items pages (see utils/filters.js).
// withEntryFilters adds transaction type and date range (Transactions page only).
// withStock: false hides stock status (encoders don't see stock). withStockCounts: false
// hides the stock counts, which are for today's balance (the Daily Report can be for a past day).
// allWarehouses: offer the choices of every warehouse the user has, not just the one on screen.
// withAdded: the "Added today"
// and "Added by" filters (Items page only). withChecked: the Balance filter (marked correct or not;
// Items page only). withTransacted: the Last transaction filter (has one or not; Items page only,
// for users who see stock). align: see FilterPopover.
type StockCounts = NonNullable<ItemFacets['stock']>

interface FilterDropdownProps {
  filters: Filters
  onApply: (filters: Filters) => void
  withEntryFilters?: boolean
  withStock?: boolean
  withStockCounts?: boolean
  allWarehouses?: boolean
  withAdded?: boolean
  withChecked?: boolean
  withTransacted?: boolean
  align?: 'start' | 'end'
}

export default function FilterDropdown({
  filters,
  onApply,
  withEntryFilters = false,
  withStock = true,
  withStockCounts = true,
  allWarehouses = false,
  withAdded = false,
  withChecked = false,
  withTransacted = false,
  align = 'end',
}: FilterDropdownProps) {
  const [facets, setFacets] = useState<ItemFacets | null>(null)
  const [facetsError, setFacetsError] = useState(false)

  // Fetched on every open, so the counts are current.
  function loadFacets() {
    setFacetsError(false)
    getItemFacets({ allWarehouses })
      .then(setFacets)
      .catch(() => setFacetsError(true))
  }

  return (
    <FilterPopover
      value={filters}
      empty={EMPTY_FILTERS}
      countOf={countActiveFilters}
      onApply={onApply}
      onOpen={loadFacets}
      align={align}
    >
      {({ draft, set, idPrefix }) => (
        <>
          {withEntryFilters && (
            <>
              <section className="filter-section">
                <SegmentedControl
                  label="Transaction type"
                  name={`${idPrefix}-type`}
                  options={TYPE_OPTIONS}
                  value={draft.type}
                  onChange={(type) => set({ type })}
                />
              </section>

              <DateRangeSection from={draft.from} to={draft.to} onChange={set} />
            </>
          )}

          {withStock && (
            <section className="filter-section">
              <h3 className="filter-title">Stock status</h3>
              <div className="filter-options" role="radiogroup" aria-label="Stock status">
                {STOCK_OPTIONS.map((option) => (
                  <label key={option.value} className="filter-option">
                    <input
                      type="radio"
                      name={`${idPrefix}-stock`}
                      checked={draft.stock === option.value}
                      onChange={() => set({ stock: option.value })}
                    />
                    <span className="filter-option-label">{option.label}</span>
                    {option.value && withStockCounts && facets?.stock && (
                      <span className="filter-option-count">{formatNumber(facets.stock[option.value as keyof StockCounts])}</span>
                    )}
                  </label>
                ))}
              </div>
            </section>
          )}

          {withChecked && (
            <section className="filter-section">
              <h3 className="filter-title">Balance</h3>
              <div className="filter-options" role="radiogroup" aria-label="Balance">
                {CHECKED_OPTIONS.map((option) => (
                  <label key={option.value} className="filter-option">
                    <input
                      type="radio"
                      name={`${idPrefix}-checked`}
                      checked={draft.checked === option.value}
                      onChange={() => set({ checked: option.value })}
                    />
                    <span className="filter-option-label">{option.label}</span>
                    {option.value && facets?.checked && (
                      <span className="filter-option-count">{formatNumber(facets.checked[option.value as keyof YesNoCounts])}</span>
                    )}
                  </label>
                ))}
              </div>
            </section>
          )}

          {withTransacted && (
            <section className="filter-section">
              <h3 className="filter-title">Last transaction</h3>
              <div className="filter-options" role="radiogroup" aria-label="Last transaction">
                {TRANSACTED_OPTIONS.map((option) => (
                  <label key={option.value} className="filter-option">
                    <input
                      type="radio"
                      name={`${idPrefix}-transacted`}
                      checked={draft.transacted === option.value}
                      onChange={() => set({ transacted: option.value })}
                    />
                    <span className="filter-option-label">{option.label}</span>
                    {option.value && facets?.transacted && (
                      <span className="filter-option-count">{formatNumber(facets.transacted[option.value as keyof YesNoCounts])}</span>
                    )}
                  </label>
                ))}
              </div>
            </section>
          )}

          {withAdded && (
            <section className="filter-section">
              <h3 className="filter-title">Date added</h3>
              <div className="filter-options">
                <label className="filter-option">
                  <input
                    type="checkbox"
                    checked={draft.added === 'today'}
                    onChange={(e) => set({ added: e.target.checked ? 'today' : '' })}
                  />
                  <span className="filter-option-label">Added today</span>
                  {facets?.addedToday !== undefined && <span className="filter-option-count">{formatNumber(facets.addedToday)}</span>}
                </label>
              </div>
            </section>
          )}

          {withAdded && (
            <ChecklistSection
              title="Added by"
              options={addedByOptions(facets?.addedBy, draft)}
              error={facetsError}
              selected={draft.addedBy}
              onChange={(addedBy) => set({ addedBy })}
            />
          )}

          {LIST_FILTERS.map(({ key, label, facet }) => (
            <ChecklistSection
              key={key}
              title={label}
              options={facets?.[facet]}
              error={facetsError}
              selected={draft[key]}
              onChange={(values) => set({ [key]: values } as Partial<Filters>)}
            />
          ))}
        </>
      )}
    </FilterPopover>
  )
}
