// The columns of the Daily Report and Transaction Report, in their order, and which ones the user
// has hidden (?hide=category,brand). The Excel export gets the same ?hide=, so it has the same columns.
// Keep the keys and order in step with backend summaryReport.service.ts DAILY_REPORT_COLUMNS and
// TRANSACTION_REPORT_COLUMNS.
export interface ReportColumn {
  key: string
  label: string
  // Shown only for a date range (Daily Report beginning balance and net change).
  rangeOnly?: boolean
  // Shown only when an item had a physical count in the period (Transaction Report).
  adjustOnly?: boolean
  isNumber?: boolean
  // A warehouse's balance (All Warehouses Balance); its key is the cost center.
  isWarehouse?: boolean
}

// Always shown: what the report is about.
const LOCKED_COLUMNS =['description', 'endingBalance']

export const DAILY_REPORT_COLUMNS: ReportColumn[] = [
  { key: 'itemId', label: 'Item ID' },
  { key: 'description', label: 'Item description' },
  { key: 'brand', label: 'Brand name' },
  { key: 'category', label: 'Category' },
  { key: 'beginningBalance', label: 'Beginning balance', rangeOnly: true, isNumber: true },
  { key: 'netChange', label: 'Net change', rangeOnly: true, isNumber: true },
  { key: 'endingBalance', label: 'Ending balance', isNumber: true },
  { key: 'lastTransactionDate', label: 'Last transaction date', isNumber: true },
]

export const TRANSACTION_REPORT_COLUMNS: ReportColumn[] = [
  { key: 'itemId', label: 'Item ID' },
  { key: 'description', label: 'Item description' },
  { key: 'brand', label: 'Brand name' },
  { key: 'category', label: 'Category' },
  { key: 'in', label: 'In', isNumber: true },
  { key: 'out', label: 'Out', isNumber: true },
  { key: 'adjust', label: 'Count adj.', adjustOnly: true, isNumber: true },
  { key: 'endingBalance', label: 'Ending balance', isNumber: true },
]

// The All Warehouses Balance columns: one per warehouse the server sends. Keep the other keys and the
// order in step with backend reports.controller.ts warehouseBalances.
export function warehouseReportColumns(warehouses: { value: string; label: string }[]): ReportColumn[] {
  return [
    { key: 'description', label: 'Item description' },
    { key: 'category', label: 'Category' },
    { key: 'brand', label: 'Brand name' },
    ...warehouses.map(({ value, label }) => ({ key: value, label, isNumber: true, isWarehouse: true })),
    { key: 'total', label: 'Total', isNumber: true },
  ]
}

export const isHideable = (column: ReportColumn) => !LOCKED_COLUMNS.includes(column.key)

// The hidden column keys in ?hide=, in the report's order. Unknown and locked keys are dropped.
export function readHidden(searchParams: URLSearchParams, columns: ReportColumn[]): string[] {
  const keys = (searchParams.get('hide') ?? '').split(',').map((key) => key.trim())
  return columns.filter((column) => isHideable(column) && keys.includes(column.key)).map((column) => column.key)
}

// readHidden for All Warehouses Balance, which always shows a warehouse: hiding every one hides none,
// as the server does.
export function readHiddenWarehouses(searchParams: URLSearchParams, columns: ReportColumn[]): string[] {
  const hidden = readHidden(searchParams, columns)
  const warehouses = columns.filter((column) => column.isWarehouse).map((column) => column.key)
  return warehouses.every((key) => hidden.includes(key)) ? hidden.filter((key) => !warehouses.includes(key)) : hidden
}

// The search params with ?hide= set to `hidden` (or removed when nothing is hidden).
export function withHidden(searchParams: URLSearchParams, hidden: string[]): URLSearchParams {
  const params = new URLSearchParams(searchParams)
  if (hidden.length) params.set('hide', hidden.join(','))
  else params.delete('hide')
  return params
}

// The columns that apply to this report (range / count adjustment), for the Columns menu.
export function applicableColumns(
  columns: ReportColumn[],
  { isRange = false, hasAdjust = false }: { isRange?: boolean; hasAdjust?: boolean } = {},
): ReportColumn[] {
  return columns.filter((column) => (!column.rangeOnly || isRange) && (!column.adjustOnly || hasAdjust))
}

// The columns the report shows: those that apply, less the hidden ones.
export function visibleColumns(
  columns: ReportColumn[],
  hidden: string[],
  options: { isRange?: boolean; hasAdjust?: boolean } = {},
): ReportColumn[] {
  return applicableColumns(columns, options).filter((column) => !hidden.includes(column.key))
}
