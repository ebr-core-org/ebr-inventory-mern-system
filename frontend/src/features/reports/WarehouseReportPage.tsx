import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import Button from '../../components/ui/Button'
import Icon from '../../components/ui/Icon'
import Logo from '../../components/ui/Logo'
import PickDateDialog from '../../components/ui/PickDateDialog'
import SortSelect from '../../components/filters/SortSelect'
import { getErrorMessage } from '../../api/auth'
import { exportWarehouseReport, getWarehouseReport } from '../../api/reports'
import { COST_CENTERS } from '../../utils/costCenters'
import { formatDate, formatNumber, todayInputValue } from '../../utils/format'
import { applyParamChanges } from '../../utils/params'
import { WAREHOUSE_REPORT_SORTS, readSort } from '../../utils/sorts'
import arrowLeftIcon from '../../assets/icons/arrow-left.svg'
import calendarIcon from '../../assets/icons/calendar.svg'
import downloadIcon from '../../assets/icons/download.svg'
import printIcon from '../../assets/icons/print.svg'
import type { WarehouseReport } from '../../api/types'
import ReportFilterBar from './ReportFilterBar'
import { useReportFilters } from './useReportFilters'
import '../transactions/TransactionsPage.css'
import './DailyReportPage.css'

const PAGE_SIZE = 25

const longDate = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
const dateTime = new Intl.DateTimeFormat('en-US', {
  month: '2-digit',
  day: '2-digit',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})
const toDate = (day: string) => new Date(`${day}T00:00:00Z`)

// The last finished request (see requestKey).
interface ReportResponse {
  key: string | null
  data: WarehouseReport | null
  error: string
}

// All Warehouses Balance: every product's balance at the end of ?date= in each warehouse the user may
// open, and the total, from /reports/warehouses. The server decides the warehouse columns; the
// warehouse picked in the sidebar doesn't matter. Pages on screen; Print prints every item.
// ?sort= and the filters (useReportFilters) apply on screen, in print and in Excel.
export default function WarehouseReportPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const date = searchParams.get('date') || todayInputValue()
  const sort = readSort(searchParams, WAREHOUSE_REPORT_SORTS)
  const filterState = useReportFilters()
  const { filterKey, itemFilters, filterText } = filterState
  // A new date, sort or filter starts on page 1.
  const view = `${date}|${sort}|${filterKey}`
  const [page, setPage] = useState({ view, number: 1 })
  // The last finished request; it's loading while that isn't the current request.
  const [response, setResponse] = useState<ReportResponse>({ key: null, data: null, error: '' })
  const [isPickingDate, setIsPickingDate] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [isExporting, setIsExporting] = useState(false)
  const [exportError, setExportError] = useState('')

  const requestKey = `${view}|${reloadKey}`
  useEffect(() => {
    const controller = new AbortController()
    getWarehouseReport({ date, sort, filters: itemFilters }, { signal: controller.signal })
      .then((data) => setResponse({ key: requestKey, data, error: '' }))
      .catch((err) => {
        if (controller.signal.aborted) return
        setResponse({ key: requestKey, data: null, error: getErrorMessage(err, 'Could not generate the report.') })
      })
    return () => controller.abort()
  }, [date, sort, itemFilters, requestKey])

  async function handleExport() {
    setIsExporting(true)
    setExportError('')
    try {
      await exportWarehouseReport({ date, sort, filters: itemFilters })
    } catch (err) {
      setExportError(getErrorMessage(err, 'Could not export the report.'))
    } finally {
      setIsExporting(false)
    }
  }

  const { data } = response
  const isLoading = response.key !== requestKey
  const rows = data?.rows ?? []
  const warehouses = data?.warehouses ?? []
  const warehouseText =
    warehouses.length === COST_CENTERS.length ? 'All warehouses' : warehouses.map((warehouse) => warehouse.label).join(', ')
  const canOutput = !isLoading && rows.length > 0
  const pageNumber = page.view === view ? page.number : 1
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
  const first = rows.length ? (pageNumber - 1) * PAGE_SIZE : 0
  const last = Math.min(first + PAGE_SIZE, rows.length)
  const dateText = longDate.format(toDate(date))

  return (
    <div className="workspace">
      <section className="workspace-content report-page is-wide prints-landscape">
        <div className="report-toolbar no-print">
          <Link to="/reports" className="report-back">
            <Icon src={arrowLeftIcon} size={16} />
            Back to reports
          </Link>
          <div className="page-actions">
            <SortSelect
              options={WAREHOUSE_REPORT_SORTS}
              value={sort}
              onChange={(next) => setSearchParams(applyParamChanges(searchParams, { sort: next }))}
            />
            <Button variant="secondary" onClick={() => setIsPickingDate(true)}>
              <Icon src={calendarIcon} />
              Change date
            </Button>
            <Button variant="secondary" onClick={handleExport} disabled={!canOutput} isLoading={isExporting}>
              {!isExporting && <Icon src={downloadIcon} />}
              Export Excel
            </Button>
            <Button onClick={() => window.print()} disabled={!canOutput}>
              <Icon src={printIcon} tone="current" />
              Print
            </Button>
          </div>
        </div>

        <ReportFilterBar
          state={filterState}
          placeholder="Search by description or brand"
          count={data && !isLoading ? rows.length : null}
          allWarehouses
        />

        {response.error && !isLoading && (
          <div className="page-error no-print" role="alert">
            {response.error}
            <Button variant="secondary" size="sm" onClick={() => setReloadKey((k) => k + 1)}>
              Try again
            </Button>
          </div>
        )}

        {exportError && (
          <div className="page-error no-print" role="alert">
            {exportError}
          </div>
        )}

        <article className={`report-card ${isLoading && data ? 'is-loading' : ''}`} aria-busy={isLoading}>
          <header className="report-header">
            <div>
              <p className="report-eyebrow">EBR Inventory System{warehouseText && ` · ${warehouseText}`}</p>
              <h1>All Warehouses Balance</h1>
              <p className="report-as-of">As of {dateText}</p>
            </div>
            <Logo size="sm" />
          </header>

          <dl className="report-meta">
            <div>
              <dt>Report date</dt>
              <dd>{formatDate(toDate(date))}</dd>
            </div>
            <div>
              <dt>Generated</dt>
              <dd>{data ? dateTime.format(new Date(data.generatedAt)) : '—'}</dd>
            </div>
            <div>
              <dt>Prepared by</dt>
              <dd>{data?.preparedBy ?? '—'}</dd>
            </div>
            {filterText && (
              <div>
                <dt>Filtered by</dt>
                <dd>{filterText}</dd>
              </div>
            )}
          </dl>

          <div className="report-table-wrap">
            <table className="report-table">
              <thead>
                <tr>
                  <th>Item description</th>
                  <th>Category</th>
                  <th>Brand name</th>
                  {warehouses.map((warehouse) => (
                    <th key={warehouse.value} className="is-number">
                      {warehouse.label}
                    </th>
                  ))}
                  <th className="is-number">Total</th>
                </tr>
              </thead>
              <tbody>
                {/* Every row is rendered so Print gets the whole report; the screen shows one page. */}
                {rows.map((row, index) => (
                  <tr
                    key={JSON.stringify([row.code, row.brand, row.category])}
                    className={index >= first && index < last ? '' : 'screen-hidden'}
                  >
                    <td className="report-code">{row.code}</td>
                    <td>{row.category || '—'}</td>
                    <td>{row.brand || '—'}</td>
                    {warehouses.map(({ value }) => (
                      <BalanceCell key={value} balance={row.balances[value]} />
                    ))}
                    <BalanceCell balance={row.total} isTotal />
                  </tr>
                ))}
              </tbody>
            </table>
            {!data && isLoading && <p className="report-empty">Generating the report…</p>}
            {data && rows.length === 0 && <p className="report-empty">{filterText ? 'No items match these filters.' : 'No items yet.'}</p>}
          </div>

          {data && rows.length > 0 && (
            <footer className="report-footer">
              <span className="no-print">
                Showing {formatNumber(first + 1)}–{formatNumber(last)} of {formatNumber(rows.length)} items
              </span>
              <span className="print-only">{formatNumber(rows.length)} items</span>
              <div className="table-pager no-print">
                <span className="table-page-count">
                  Page {formatNumber(pageNumber)} of {formatNumber(totalPages)}
                </span>
                <Button variant="ghost" size="sm" disabled={pageNumber <= 1} onClick={() => setPage({ view, number: pageNumber - 1 })}>
                  Previous
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={pageNumber >= totalPages}
                  onClick={() => setPage({ view, number: pageNumber + 1 })}
                >
                  Next
                </Button>
              </div>
            </footer>
          )}

          <p className="report-note">
            Each balance is the stock on hand at the end of {dateText}. A dash (—) means the warehouse doesn't carry the item. Items are
            matched across warehouses by description, brand and category. Negative balances are shown in red.
          </p>
        </article>
      </section>

      {isPickingDate && (
        <PickDateDialog
          title="All Warehouses Balance"
          subtitle="Show balances at the end of which day?"
          initialDate={date}
          onCancel={() => setIsPickingDate(false)}
          onConfirm={(next) => {
            setIsPickingDate(false)
            setSearchParams(applyParamChanges(searchParams, { date: next }))
          }}
        />
      )}
    </div>
  )
}

// undefined: the warehouse doesn't carry the item.
function BalanceCell({ balance, isTotal = false }: { balance?: number; isTotal?: boolean }) {
  if (balance === undefined) return <td className="is-number report-muted">—</td>
  return (
    <td className={`is-number ${isTotal ? 'report-balance' : ''} ${balance < 0 ? 'is-negative' : ''}`}>{formatNumber(balance)}</td>
  )
}
