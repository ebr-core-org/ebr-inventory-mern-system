// A ?sort= choice: the URL value and what the dropdown shows.
export interface SortChoice {
  value: string
  label: string
}

// The ?sort= choices of the Transactions and Items pages. '' is each page's own default order.
// Keep in step with backend utils/filters.js SORTS.
const SORT_CHOICES: SortChoice[] = [
  { value: 'description', label: 'Item description (A–Z)' },
  { value: 'description-desc', label: 'Item description (Z–A)' },
  { value: 'brand', label: 'Brand name (A–Z)' },
  { value: 'added-desc', label: 'Date added (newest first)' },
  { value: 'added', label: 'Date added (oldest first)' },
]

export const TRANSACTION_SORTS: SortChoice[] = [{ value: '', label: 'Recent activity' }, ...SORT_CHOICES]
export const ITEM_SORTS: SortChoice[] = [{ value: '', label: 'Item ID' }, ...SORT_CHOICES]

// The Daily Report's ?sort= choices; '' (the default) is category.
// Keep in step with backend reports.controller.js DAILY_SORTS.
export const DAILY_REPORT_SORTS: SortChoice[] = [
  { value: '', label: 'Category (A–Z)' },
  { value: 'item-id', label: 'Item ID' },
  { value: 'description', label: 'Item description (A–Z)' },
  { value: 'brand', label: 'Brand name (A–Z)' },
]

// The All Warehouses Balance report's ?sort= choices; '' (the default) is category.
// Keep in step with backend reports.controller.ts WAREHOUSE_SORTS.
export const WAREHOUSE_REPORT_SORTS: SortChoice[] = [
  { value: '', label: 'Category (A–Z)' },
  { value: 'description', label: 'Item description (A–Z)' },
  { value: 'brand', label: 'Brand name (A–Z)' },
]

// The URL value, or '' when it isn't one of `options`.
export function readSort(searchParams: URLSearchParams, options: SortChoice[]): string {
  const value = searchParams.get('sort') ?? ''
  return options.some((o) => o.value === value) ? value : ''
}
