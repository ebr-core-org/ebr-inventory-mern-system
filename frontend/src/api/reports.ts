import api, { cleanParams } from './client'
import { saveDownload } from './download'
import type { DailyReport, Id, Period, ReconcileReport, RequestOptions, TransactionReport, WarehouseReport } from './types'

// The item filter of the Daily Report and All Warehouses Balance. stock is the balance on the
// report's day, not today's.
export interface ReportFilters {
  search?: string
  stock?: string
  category?: string[]
  brand?: string[]
}

// Daily Report: every item's ending balance at the end of `to` ("YYYY-MM-DD"), and for a range
// (from < to) its beginning balance when `from` starts. filters: only the matching items. sort: a DAILY_REPORT_SORTS value ('' = category).
export async function getDailyReport(
  { from, to, sort, filters }: Period & { sort?: string; filters?: ReportFilters },
  { signal }: RequestOptions = {},
): Promise<DailyReport> {
  const { data } = await api.get<DailyReport>('/reports/daily', { params: cleanParams({ ...filters, from, to, sort }), signal })
  return data
}

// The Daily Report as an Excel file, saved by the browser. hide: the column keys hidden on the page
// (utils/reportColumns.ts), left out of the file too.
export async function exportDailyReport({
  from,
  to,
  sort,
  hide = [],
  filters,
}: Period & { sort?: string; hide?: string[]; filters?: ReportFilters }): Promise<void> {
  const response = await api.get<Blob>('/reports/daily/export', {
    params: cleanParams({ ...filters, from, to, sort, hide: hide.join(',') }),
    responseType: 'blob',
  })
  saveDownload(response, `EBR_Daily_Report_${from === to ? to : `${from}_to_${to}`}.xlsx`)
}

// All Warehouses Balance: each product's balance at the end of `date` ("YYYY-MM-DD") in every
// warehouse the user may open. sort: a WAREHOUSE_REPORT_SORTS value.
// hide: hidden column keys; hidden warehouses don't count in the totals.
interface WarehouseReportQuery {
  date: string
  sort?: string
  hide?: string[]
  filters?: ReportFilters
}

export async function getWarehouseReport(
  { date, sort, hide = [], filters }: WarehouseReportQuery,
  { signal }: RequestOptions = {},
): Promise<WarehouseReport> {
  const { data } = await api.get<WarehouseReport>('/reports/warehouses', {
    params: cleanParams({ ...filters, date, sort, hide: hide.join(',') }),
    signal,
  })
  return data
}

// The same report as an Excel file, saved by the browser.
export async function exportWarehouseReport({ date, sort, hide = [], filters }: WarehouseReportQuery): Promise<void> {
  const response = await api.get<Blob>('/reports/warehouses/export', {
    params: cleanParams({ ...filters, date, sort, hide: hide.join(',') }),
    responseType: 'blob',
  })
  saveDownload(response, `EBR_All_Warehouses_Balance_${date}.xlsx`)
}

// Transaction Report: IN and OUT totals per item from `from` to `to` ("YYYY-MM-DD", both included).
export async function getTransactionReport({ from, to }: Period, { signal }: RequestOptions = {}): Promise<TransactionReport> {
  const { data } = await api.get<TransactionReport>('/reports/transactions', { params: { from, to }, signal })
  return data
}

// The Transaction Report as an Excel file, saved by the browser, less the columns hidden on the page.
export async function exportTransactionReport({ from, to, hide = [] }: Period & { hide?: string[] }): Promise<void> {
  const response = await api.get<Blob>('/reports/transactions/export', {
    params: cleanParams({ from, to, hide: hide.join(',') }),
    responseType: 'blob',
  })
  saveDownload(response, `EBR_Transaction_Report_${from === to ? from : `${from}_to_${to}`}.xlsx`)
}

// Stockcard: every item's transactions from `from` to `to` ("YYYY-MM-DD", both included) as an
// Excel file, saved by the browser.
export async function exportStockcard({ from, to }: Period): Promise<void> {
  const response = await api.get<Blob>('/reports/stockcard/export', { params: { from, to }, responseType: 'blob' })
  saveDownload(response, `EBR_Stockcard_${from === to ? from : `${from}_to_${to}`}.xlsx`)
}

// Reconcile: one item's transactions, oldest first. from / to ("YYYY-MM-DD") are optional.
export async function getReconcile(
  itemId: Id,
  { from, to }: Partial<Period> = {},
  { signal }: RequestOptions = {},
): Promise<ReconcileReport> {
  const { data } = await api.get<ReconcileReport>(`/reports/reconcile/${itemId}`, { params: cleanParams({ from, to }), signal })
  return data
}

// The item's transactions as an Excel file, saved by the browser.
export async function exportReconcile(itemId: Id, { from, to }: Partial<Period> = {}): Promise<void> {
  const response = await api.get<Blob>(`/reports/reconcile/${itemId}/export`, {
    params: cleanParams({ from, to }),
    responseType: 'blob',
  })
  saveDownload(response, 'EBR_Reconcile.xlsx')
}
