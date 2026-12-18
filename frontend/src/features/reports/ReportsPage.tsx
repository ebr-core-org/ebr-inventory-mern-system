import { useId, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import Button from '../../components/ui/Button'
import DateRangeFields from '../../components/ui/DateRangeFields'
import { useAuth } from '../auth/useAuth'
import { getErrorMessage } from '../../api/auth'
import { exportStockcard } from '../../api/reports'
import { can } from '../../utils/permissions'
import { isValidRange, rangePeriod, type DateRange } from '../../utils/dateRange'
import { todayInputValue } from '../../utils/format'
import reportIcon from '../../assets/icons/report.svg'
import Icon from '../../components/ui/Icon'
import '../../components/ui/ConfirmDialog.css'
import '../../components/ui/TextField.css'
import '../transactions/TransactionsPage.css'
import './ReportsPage.css'

// Reports: one card per report the user may open, each with its dates and a Generate button.
// Open to users with any report permission (App.tsx); each card checks its own.
export default function ReportsPage() {
  const { user } = useAuth()

  return (
    <div className="workspace">
      <section className="workspace-content">
        <header className="page-header">
          <h1>Reports</h1>
        </header>
        <div className="reports-grid">
          {can(user, 'viewDailyReport') && <DailyReportCard />}
          {can(user, 'viewDailyReport') && <WarehouseReportCard />}
          {can(user, 'viewTransactionReport') && <TransactionReportCard />}
          {can(user, 'viewTransactionReport') && <StockcardCard />}
        </div>
      </section>
    </div>
  )
}

interface ReportCardProps {
  title: string
  description?: ReactNode
  canGenerate: boolean
  onGenerate: () => void
  isLoading?: boolean
  error?: string
  children: ReactNode
}

function ReportCard({ title, description, canGenerate, onGenerate, isLoading = false, error = '', children }: ReportCardProps) {
  const titleId = useId()
  return (
    <form
      className="reports-card"
      aria-labelledby={titleId}
      onSubmit={(event) => {
        event.preventDefault()
        if (canGenerate) onGenerate()
      }}
    >
      <div className="reports-card-heading">
        <span className="reports-card-icon" aria-hidden="true">
          <Icon src={reportIcon} tone="strong" />
        </span>
        <div>
          <h2 id={titleId}>{title}</h2>
          <p className="reports-card-description">{description}</p>
        </div>
      </div>
      <div className="reports-card-fields">{children}</div>
      {error && (
        <div className="field-error reports-card-error" role="alert">
          {error}
        </div>
      )}
      <footer>
        <Button type="submit" disabled={!canGenerate} isLoading={isLoading}>
          Generate
        </Button>
      </footer>
    </form>
  )
}

// A single day today, the starting value of both cards' period fields.
function todayRange(): DateRange {
  const today = todayInputValue()
  return { mode: 'day', from: today, to: today }
}

// Single day keeps the ?date= link; a range opens ?from=&to=.
function dailyReportPath(range: DateRange) {
  const { from, to } = rangePeriod(range)
  return `/reports/daily?${new URLSearchParams(from === to ? { date: to } : { from, to })}`
}

function DailyReportCard() {
  const navigate = useNavigate()
  const [range, setRange] = useState(todayRange)

  return (
    <ReportCard
      title="Daily Report"
      canGenerate={isValidRange(range)}
      onGenerate={() => navigate(dailyReportPath(range))}
    >
      <DateRangeFields {...range} onChange={setRange} />
    </ReportCard>
  )
}

// Every product's balance in each warehouse the user has, side by side, on one day.
function WarehouseReportCard() {
  const navigate = useNavigate()
  const dateId = useId()
  const [date, setDate] = useState(todayInputValue)

  return (
    <ReportCard
      title="All Warehouses Balance"
      canGenerate={Boolean(date)}
      onGenerate={() => navigate(`/reports/warehouses?${new URLSearchParams({ date })}`)}
    >
      <div className="field pick-date-field">
        <label className="field-label" htmlFor={dateId}>
          Date
        </label>
        <input id={dateId} type="date" className="field-input" required value={date} onChange={(e) => setDate(e.target.value)} />
      </div>
    </ReportCard>
  )
}

function TransactionReportCard() {
  const navigate = useNavigate()
  const [range, setRange] = useState(todayRange)

  return (
    <ReportCard
      title="Transaction Report"
      canGenerate={isValidRange(range)}
      onGenerate={() => navigate(`/reports/transactions?${new URLSearchParams(rangePeriod(range))}`)}
    >
      <DateRangeFields {...range} onChange={setRange} />
    </ReportCard>
  )
}

// Downloads an Excel file with the transactions of each item that moved in the period, instead of opening a page.
function StockcardCard() {
  const [range, setRange] = useState(todayRange)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState('')

  async function handleGenerate() {
    setIsLoading(true)
    setError('')
    try {
      await exportStockcard(rangePeriod(range))
    } catch (err) {
      setError(getErrorMessage(err, 'Could not generate the stockcard.'))
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <ReportCard
      title="Stockcard"
      canGenerate={isValidRange(range) && !isLoading}
      onGenerate={handleGenerate}
      isLoading={isLoading}
      error={error}
    >
      <DateRangeFields {...range} onChange={setRange} />
    </ReportCard>
  )
}
