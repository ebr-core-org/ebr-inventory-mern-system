import { formatDate } from './format'

// Filters live in the URL query string, so a filtered view survives a refresh and can be shared.
// Entry filters (type, from, to) only apply on the Transactions page; added (date added) and
// addedBy (user _ids), checked (balance marked correct: yes / no) and transacted (has a last
// transaction: yes / no) only on the Items page.
// A type (not an interface) so it also fits the API's ItemFilters (a plain record of strings and lists).
export type Filters = {
  type: string
  from: string
  to: string
  stock: string
  checked: string
  transacted: string
  added: string
  addedBy: string[]
  category: string[]
  brand: string[]
}

// A list filter: its key in Filters, and where the dropdown finds its choices.
export interface ListFilter {
  key: 'category' | 'brand'
  label: string
  facet: 'categories' | 'brands'
}

// An option of a one-choice filter (stock, checked, transacted).
export interface FilterOption {
  value: string
  label: string
}

export interface FilterChip {
  id: string
  label: string
  // The filters with this chip's value removed.
  without: Filters
}

export const EMPTY_FILTERS: Filters = { type: '', from: '', to: '', stock: '', checked: '', transacted: '', added: '', addedBy: [], category: [], brand: [] }

// The Brand filter's "No brand" choice: items with an empty brand. Keep in step with backend utils/filters.js.
export const NO_BRAND = '__NONE__'

// facet: where the dropdown finds the choices in GET /api/items/facets.
export const LIST_FILTERS: ListFilter[] = [
  { key: 'category', label: 'Category', facet: 'categories' },
  { key: 'brand', label: 'Brand', facet: 'brands' },
]

export const STOCK_OPTIONS: FilterOption[] = [
  { value: '', label: 'Any' },
  { value: 'in', label: 'In stock' },
  { value: 'out', label: 'Out of stock' },
  { value: 'negative', label: 'Negative' },
]

// The Items page's Balance filter: items an admin marked as "Correct balance", or not.
export const CHECKED_OPTIONS: FilterOption[] = [
  { value: '', label: 'Any' },
  { value: 'yes', label: 'Correct balance' },
  { value: 'no', label: 'Not checked' },
]

// The Items page's Last transaction filter: items with any ledger entry (BALANCE FORWARDED counts), or none.
export const TRANSACTED_OPTIONS: FilterOption[] = [
  { value: '', label: 'Any' },
  { value: 'yes', label: 'Has transactions' },
  { value: 'no', label: 'No transactions' },
]

export function readFilters(searchParams: URLSearchParams): Filters {
  return {
    type: searchParams.get('type') ?? '',
    from: searchParams.get('from') ?? '',
    to: searchParams.get('to') ?? '',
    stock: searchParams.get('stock') ?? '',
    checked: searchParams.get('checked') ?? '',
    transacted: searchParams.get('transacted') ?? '',
    added: searchParams.get('added') ?? '',
    addedBy: searchParams.getAll('addedBy'),
    category: searchParams.getAll('category'),
    brand: searchParams.getAll('brand'),
  }
}

export function countActiveFilters(filters: Filters): number {
  return (
    (filters.type ? 1 : 0) +
    (filters.from || filters.to ? 1 : 0) +
    (filters.stock ? 1 : 0) +
    (filters.checked ? 1 : 0) +
    (filters.transacted ? 1 : 0) +
    (filters.added ? 1 : 0) +
    filters.addedBy.length +
    LIST_FILTERS.reduce((sum, { key }) => sum + filters[key].length, 0)
  )
}

// One chip per active filter value, each with the filters it leaves when removed.
// addedByNames: { userId: name } for the Added by chips (from the Items list response).
export function filterChips(filters: Filters, { addedByNames }: { addedByNames?: Record<string, string> } = {}): FilterChip[] {
  const chips: FilterChip[] = []
  if (filters.type) chips.push({ id: 'type', label: `Type: ${filters.type === 'ADJUST' ? 'COUNT' : filters.type}`, without: { ...filters, type: '' } })
  if (filters.from || filters.to) {
    const label =
      filters.from && filters.to
        ? filters.from === filters.to
          ? formatDay(filters.from)
          : `${formatDay(filters.from)} – ${formatDay(filters.to)}`
        : filters.from
          ? `From ${formatDay(filters.from)}`
          : `Until ${formatDay(filters.to)}`
    chips.push({ id: 'date', label: `Date: ${label}`, without: { ...filters, from: '', to: '' } })
  }
  if (filters.stock) {
    const label = STOCK_OPTIONS.find((o) => o.value === filters.stock)?.label ?? filters.stock
    chips.push({ id: 'stock', label: `Stock: ${label}`, without: { ...filters, stock: '' } })
  }
  if (filters.checked) {
    const label = CHECKED_OPTIONS.find((o) => o.value === filters.checked)?.label ?? filters.checked
    chips.push({ id: 'checked', label: `Balance: ${label}`, without: { ...filters, checked: '' } })
  }
  if (filters.transacted) {
    const label = TRANSACTED_OPTIONS.find((o) => o.value === filters.transacted)?.label ?? filters.transacted
    chips.push({ id: 'transacted', label: `Last transaction: ${label}`, without: { ...filters, transacted: '' } })
  }
  if (filters.added) chips.push({ id: 'added', label: 'Added today', without: { ...filters, added: '' } })
  for (const id of filters.addedBy) {
    chips.push({
      id: `addedBy:${id}`,
      label: `Added by: ${addedByNames?.[id] ?? 'user'}`,
      without: { ...filters, addedBy: filters.addedBy.filter((v) => v !== id) },
    })
  }
  for (const { key, label } of LIST_FILTERS) {
    for (const value of filters[key]) {
      chips.push({
        id: `${key}:${value}`,
        label: `${label}: ${key === 'brand' && value === NO_BRAND ? 'No brand' : value}`,
        without: { ...filters, [key]: filters[key].filter((v) => v !== value) },
      })
    }
  }
  return chips
}

// "2026-10-28" → "10/28/2026"
function formatDay(value: string): string {
  return formatDate(`${value}T00:00:00Z`)
}

// Date range presets, as "YYYY-MM-DD" in the user's time zone.
export function datePresets(): { label: string; from: string; to: string }[] {
  const toInput = (date: Date) => {
    const pad = (n: number) => String(n).padStart(2, '0')
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
  }
  const now = new Date()
  const today = toInput(now)
  const weekAgo = toInput(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6))
  const monthStart = toInput(new Date(now.getFullYear(), now.getMonth(), 1))
  return [
    { label: 'Today', from: today, to: today },
    { label: 'Last 7 days', from: weekAgo, to: today },
    { label: 'This month', from: monthStart, to: today },
  ]
}
