import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { filterChips, readFilters, type FilterChip, type Filters } from '../../utils/filters'
import { applyParamChanges } from '../../utils/params'
import type { ReportFilters } from '../../api/reports'

const SEARCH_DELAY_MS = 300

export interface ReportFilterState {
  // Changes only when a filter does, so e.g. hiding a column doesn't fetch the report again.
  filterKey: string
  // What the API gets.
  itemFilters: ReportFilters
  // What the Filter dropdown and chips use.
  filters: Filters
  chips: FilterChip[]
  // The filters as text for the report's header, '' when none are on.
  filterText: string
  searchText: string
  setSearchText: (text: string) => void
  applyFilters: (filters: Filters) => void
}

// The item filters of a report page, kept in its URL: ?search=, ?stock=, ?category= and ?brand=.
// A report's ?from= and ?to= are its period, not the filters of the same name (utils/filters.ts),
// so they're never read or changed here.
export function useReportFilters(): ReportFilterState {
  const [searchParams, setSearchParams] = useSearchParams()
  const filterKey = applyParamChanges('', {
    search: searchParams.get('search')?.trim(),
    stock: searchParams.get('stock'),
    category: searchParams.getAll('category'),
    brand: searchParams.getAll('brand'),
  }).toString()
  const { search, filters, itemFilters } = useMemo(() => {
    const params = new URLSearchParams(filterKey)
    const search = params.get('search') ?? ''
    const filters = readFilters(params)
    const { stock, category, brand } = filters
    return { search, filters, itemFilters: { search, stock, category, brand } }
  }, [filterKey])
  const [searchText, setSearchText] = useState(search)

  const updateParams = useCallback(
    (changes: Record<string, string | string[] | null>) =>
      setSearchParams((prev) => applyParamChanges(prev, changes), { replace: true }),
    [setSearchParams],
  )

  // Push the search box into the URL after the user stops typing.
  useEffect(() => {
    if (searchText.trim() === search) return
    const timer = setTimeout(() => updateParams({ search: searchText.trim() }), SEARCH_DELAY_MS)
    return () => clearTimeout(timer)
  }, [searchText, search, updateParams])

  const chips = filterChips(filters)
  return {
    filterKey,
    itemFilters,
    filters,
    chips,
    filterText: [search && `Search: "${search}"`, ...chips.map((chip) => chip.label)].filter(Boolean).join(', '),
    searchText,
    setSearchText,
    applyFilters: ({ stock, category, brand }) => updateParams({ stock, category, brand }),
  }
}
