import ActiveFilters from '../../components/filters/ActiveFilters'
import FilterDropdown from '../../components/filters/FilterDropdown'
import Icon from '../../components/ui/Icon'
import { EMPTY_FILTERS } from '../../utils/filters'
import { pluralize } from '../../utils/format'
import searchIcon from '../../assets/icons/search.svg'
import type { ReportFilterState } from './useReportFilters'

interface ReportFilterBarProps {
  state: ReportFilterState
  placeholder: string
  // How many items match, or null while loading.
  count: number | null
  // Offer the categories and brands of every warehouse the user has, not just the one on screen.
  allWarehouses?: boolean
}

// A report page's search box and Filter button, with the active filters under them. Not printed.
export default function ReportFilterBar({ state, placeholder, count, allWarehouses = false }: ReportFilterBarProps) {
  return (
    <div className="report-filters no-print">
      <div className="toolbar-search">
        <label className="search-input">
          <Icon src={searchIcon} tone="faint" />
          <input
            type="search"
            placeholder={placeholder}
            aria-label="Search items"
            value={state.searchText}
            onChange={(event) => state.setSearchText(event.target.value)}
          />
        </label>
        <FilterDropdown
          filters={state.filters}
          onApply={state.applyFilters}
          align="start"
          withStockCounts={false}
          allWarehouses={allWarehouses}
        />
      </div>
      <ActiveFilters
        chips={state.chips}
        onChange={state.applyFilters}
        onClearAll={() => state.applyFilters(EMPTY_FILTERS)}
        summary={
          count !== null && (
            <>
              <strong>{pluralize(count, 'item')}</strong> match
            </>
          )
        }
      />
    </div>
  )
}
