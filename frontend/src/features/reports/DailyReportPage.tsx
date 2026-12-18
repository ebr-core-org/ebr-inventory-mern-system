import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import Button from '../../components/ui/Button'
import Logo from '../../components/ui/Logo'
import PickDateRangeDialog from '../../components/ui/PickDateRangeDialog'
import SortSelect from '../../components/filters/SortSelect'
import ActiveFilters from '../../components/filters/ActiveFilters'
import FilterDropdown from '../../components/filters/FilterDropdown'
import ColumnsMenu from '../../components/filters/ColumnsMenu'
import { DAILY_REPORT_COLUMNS, applicableColumns, readHidden, visibleColumns, withHidden } from '../../utils/reportColumns'
import { getErrorMessage } from '../../api/auth'
import { exportDailyReport, getDailyReport } from '../../api/reports'
import { formatDate, formatNumber, pluralize, todayInputValue } from '../../utils/format'
import { costCenterLabel } from '../../utils/costCenters'
import { DAILY_REPORT_SORTS, readSort } from '../../utils/sorts'
import { EMPTY_FILTERS, filterChips, readFilters, type Filters } from '../../utils/filters'
import { applyParamChanges } from '../../utils/params'
import { useCostCenter } from '../costCenter/useCostCenter'
import arrowLeftIcon from '../../assets/icons/arrow-left.svg'
import calendarIcon from '../../assets/icons/calendar.svg'
import downloadIcon from '../../assets/icons/download.svg'
import printIcon from '../../assets/icons/print.svg'
import searchIcon from '../../assets/icons/search.svg'
import Icon from '../../components/ui/Icon'
import type { DailyReport, DailyReportRow } from '../../api/types'
import '../transactions/TransactionsPage.css'
import './DailyReportPage.css'

const PAGE_SIZE = 25
const SEARCH_DELAY_MS = 300

const longDate = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
const dateTime = new Intl.DateTimeFormat('en-US', {
  month: '2-digit',
  day: '2-digit',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})
const toDate = (day: string) => new Date(`${day}T00:00:00Z`)

// Daily Report (design screen 06): every item's ending balance at the end of the chosen day,
// from /reports/daily?date=YYYY-MM-DD. For a range (?from=&to=) each item also shows its
// beginning balance when `from` starts and the net change. Pages on screen; Print prints every item.
// ?sort= orders the rows (category by default, item ID, description or brand) on screen, in print and in Excel.
// ?hide= hides columns (utils/reportColumns.ts) on screen, in print and in Excel.
// ?search=, ?stock=, ?category= and ?brand= limit the items on screen, in print and in Excel. Here
// ?from= and ?to= are the report's period, not the filters of the same name (utils/filters.ts).
// The last finished request (see requestKey).
interface ReportResponse {
  key: string | null
  data: DailyReport | null
  error: string
}

export default function DailyReportPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const { costCenter } = useCostCenter()
  const date = searchParams.get('date')
  const to = searchParams.get('to') || date || searchParams.get('from') || todayInputValue()
  const from = searchParams.get('from') || to
  const isRange = from < to
  const sort = readSort(searchParams, DAILY_REPORT_SORTS)
  const hidden = readHidden(searchParams, DAILY_REPORT_COLUMNS)
  const columns = visibleColumns(DAILY_REPORT_COLUMNS, hidden, { isRange })
  // Only the filters' part of the URL, so hiding a column doesn't fetch the report again.
  const filterKey = applyParamChanges('', {
    search: searchParams.get('search')?.trim(),
    stock: searchParams.get('stock'),
    category: searchParams.getAll('category'),
    brand: searchParams.getAll('brand'),
  }).toString()
  const { search, filters } = useMemo(() => {
    const params = new URLSearchParams(filterKey)
    return { search: params.get('search') ?? '', filters: readFilters(params) }
  }, [filterKey])
  const itemFilters = useMemo(
    () => ({ search, stock: filters.stock, category: filters.category, brand: filters.brand }),
    [search, filters],
  )
  const [searchText, setSearchText] = useState(search)
  // A new period, sort or filter starts on page 1.
  const period = `${from}|${to}|${sort}|${filterKey}`
  const [page, setPage] = useState({ period, number: 1 })
  // The last finished request; it's loading while that isn't the current request.
  const [response, setResponse] = useState<ReportResponse>({ key: null, data: null, error: '' })
  const [isPickingDates, setIsPickingDates] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [isExporting, setIsExporting] = useState(false)
  const [exportError, setExportError] = useState('')

  const requestKey = `${period}|${reloadKey}`
  useEffect(() => {
    const controller = new AbortController()
    getDailyReport({ from, to, sort, filters: itemFilters }, { signal: controller.signal })
      .then((data) => setResponse({ key: requestKey, data, error: '' }))
      .catch((err) => {
        if (controller.signal.aborted) return
        setResponse({ key: requestKey, data: null, error: getErrorMessage(err, 'Could not generate the report.') })
      })
    return () => controller.abort()
  }, [from, to, sort, itemFilters, requestKey])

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

  const applyFilters = ({ stock, category, brand }: Filters) => updateParams({ stock, category, brand })

  async function handleExport() {
    setIsExporting(true)
    setExportError('')
    try {
      await exportDailyReport({ from, to, sort, hide: hidden, filters: itemFilters })
    } catch (err) {
      setExportError(getErrorMessage(err, 'Could not export the report.'))
    } finally {
      setIsExporting(false)
    }
  }

  const { data } = response
  const isLoading = response.key !== requestKey
  const rows = data?.rows ?? []
  const chips = filterChips(filters)
  const filterText = [search && `Search: "${search}"`, ...chips.map((chip) => chip.label)].filter(Boolean).join(', ')
  const canOutput = !isLoading && rows.length > 0
  const pageNumber = page.period === period ? page.number : 1
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
  const first = rows.length ? (pageNumber - 1) * PAGE_SIZE : 0
  const last = Math.min(first + PAGE_SIZE, rows.length)
  const asOfText = longDate.format(toDate(to))
  const periodText = isRange ? longDate.formatRange(toDate(from), toDate(to)) : asOfText

  return (
    <div className="workspace">
      <section className="workspace-content report-page is-wide">
        <div className="report-toolbar no-print">
          <Link to="/reports" className="report-back">
            <Icon src={arrowLeftIcon} size={16} />
            Back to reports
          </Link>
          <div className="page-actions">
            <SortSelect
              options={DAILY_REPORT_SORTS}
              value={sort}
              onChange={(next) => {
                const params = new URLSearchParams(searchParams)
                if (next) params.set('sort', next)
                else params.delete('sort')
                setSearchParams(params)
              }}
            />
            <ColumnsMenu
              columns={applicableColumns(DAILY_REPORT_COLUMNS, { isRange })}
              hidden={hidden}
              onChange={(next) => setSearchParams(withHidden(searchParams, next), { replace: true })}
            />
            <Button variant="secondary" onClick={() => setIsPickingDates(true)}>
              <Icon src={calendarIcon} />
              Change dates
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

        <div className="report-filters no-print">
          <div className="toolbar-search">
            <label className="search-input">
              <Icon src={searchIcon} tone="faint" />
              <input
                type="search"
                placeholder="Search by item ID, description, brand or type"
                aria-label="Search items"
                value={searchText}
                onChange={(event) => setSearchText(event.target.value)}
              />
            </label>
            <FilterDropdown filters={filters} onApply={applyFilters} align="start" withStockCounts={false} />
          </div>
          <ActiveFilters
            chips={chips}
            onChange={applyFilters}
            onClearAll={() => applyFilters(EMPTY_FILTERS)}
            summary={
              data &&
              !isLoading && (
                <>
                  <strong>{pluralize(rows.length, 'item')}</strong> match
                </>
              )
            }
          />
        </div>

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
              <p className="report-eyebrow">EBR Inventory System · {costCenterLabel(costCenter)}</p>
              <h1>Daily Report</h1>
              <p className="report-as-of">{isRange ? `For ${periodText}` : `As of ${asOfText}`}</p>
            </div>
            <Logo size="sm" />
          </header>

          <dl className="report-meta">
            <div>
              <dt>{isRange ? 'Period' : 'Report date'}</dt>
              <dd>{isRange ? `${formatDate(toDate(from))} – ${formatDate(toDate(to))}` : formatDate(toDate(to))}</dd>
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
                  {columns.map((column) => (
                    <th key={column.key} className={column.isNumber ? 'is-number' : undefined}>
                      {column.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {/* Every row is rendered so Print gets the whole report; the screen shows one page. */}
                {rows.map((row, index) => (
                  <tr key={row._id} className={index >= first && index < last ? '' : 'screen-hidden'}>
                    {columns.map((column) => (
                      <DailyCell key={column.key} column={column.key} row={row} />
                    ))}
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
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={pageNumber <= 1}
                  onClick={() => setPage({ period, number: pageNumber - 1 })}
                >
                  Previous
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={pageNumber >= totalPages}
                  onClick={() => setPage({ period, number: pageNumber + 1 })}
                >
                  Next
                </Button>
              </div>
            </footer>
          )}

          <p className="report-note">
            {isRange &&
              `Beginning balance is each item's stock on hand when ${longDate.format(toDate(from))} starts; net change is the difference to the ending balance. `}
            Ending balance is each item's stock on hand at the end of {asOfText}.
            {(data?.negativeCount ?? 0) > 0 && ` ${formatNumber(data!.negativeCount)} negative balances are shown in red so they can be checked.`}
            {data?.negativeCount === 0 && ' Negative balances are shown in red so they can be checked.'}
          </p>
        </article>
      </section>

      {isPickingDates && (
        <PickDateRangeDialog
          title="Generate Daily Report"
          subtitle="Show balances for which day or dates?"
          initialFrom={from}
          initialTo={to}
          onCancel={() => setIsPickingDates(false)}
          onConfirm={(next) => {
            setIsPickingDates(false)
            // Only the dates change: the sort, hidden columns and filters stay.
            const isDay = next.from === next.to
            setSearchParams(
              applyParamChanges(searchParams, {
                date: isDay ? next.to : null,
                from: isDay ? null : next.from,
                to: isDay ? null : next.to,
              }),
            )
          }}
        />
      )}
    </div>
  )
}

// One cell of a Daily Report row, by column key (utils/reportColumns.ts DAILY_REPORT_COLUMNS).
function DailyCell({ column, row }: { column: string; row: DailyReportRow }) {
  switch (column) {
    case 'itemId':
      return <td className="report-muted">{row.itemId || '—'}</td>
    case 'description':
      return <td className="report-code">{row.code}</td>
    case 'brand':
      return <td>{row.brand || '—'}</td>
    case 'typeDesign':
      return <td>{row.typeDesign || '—'}</td>
    case 'category':
      return <td>{row.category || '—'}</td>
    case 'beginningBalance':
      return <td className={`is-number ${row.beginningBalance! < 0 ? 'is-negative' : ''}`}>{formatNumber(row.beginningBalance)}</td>
    case 'netChange':
      return <td className="is-number report-muted">{netChange(row)}</td>
    case 'endingBalance':
      return (
        <td className={`is-number report-balance ${row.endingBalance < 0 ? 'is-negative' : ''}`}>{formatNumber(row.endingBalance)}</td>
      )
    case 'lastTransactionDate':
      return <td className="is-number report-muted">{formatDate(row.lastTransactionDate)}</td>
    default:
      return <td />
  }
}

// "+3", "-2" or "0": ending minus beginning balance.
function netChange(row: DailyReportRow) {
  const change = row.endingBalance - row.beginningBalance!
  return change > 0 ? `+${formatNumber(change)}` : formatNumber(change)
}
