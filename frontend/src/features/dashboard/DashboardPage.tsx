import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import Badge from '../../components/ui/Badge'
import Button from '../../components/ui/Button'
import { getErrorMessage } from '../../api/auth'
import { getDashboard } from '../../api/dashboard'
import { useLiveUpdates } from '../../hooks/useLiveUpdates'
import { useAuth } from '../auth/useAuth'
import { TRANSACTION_VIEW_PERMISSIONS, can, canAny } from '../../utils/permissions'
import { costCenterLabel } from '../../utils/costCenters'
import { useCostCenter } from '../costCenter/useCostCenter'
import { formatDate, formatNumber, todayInputValue } from '../../utils/format'
import type { Dashboard, User } from '../../api/types'
import alertIcon from '../../assets/icons/alert-triangle.svg'
import Icon from '../../components/ui/Icon'
import '../transactions/TransactionsPage.css'
import './DashboardPage.css'

// Changes from other PCs that land within this window cause a single re-fetch.
const LIVE_REFRESH_DELAY_MS = 500

// The last finished request (see reloadKey).
interface DashboardResponse {
  key: number | null
  data: Dashboard | null
  error: string
}

// Home page for every signed-in user: today's movement, reservations and stock for the cost
// center, and the latest entries. The API leaves out what the user can't see.
export default function DashboardPage() {
  const { user } = useAuth()
  const [reloadKey, setReloadKey] = useState(0)
  // The last finished request; it's loading while that isn't the current request.
  const [response, setResponse] = useState<DashboardResponse>({ key: null, data: null, error: '' })

  useEffect(() => {
    const controller = new AbortController()
    getDashboard({ signal: controller.signal })
      .then((data) => setResponse({ key: reloadKey, data, error: '' }))
      .catch((err) => {
        if (controller.signal.aborted) return
        const message = getErrorMessage(err, 'Could not load the dashboard.')
        setResponse((prev) => ({ key: reloadKey, data: prev.data, error: message }))
      })
    return () => controller.abort()
  }, [reloadKey])

  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  useLiveUpdates(() => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setReloadKey((k) => k + 1), LIVE_REFRESH_DELAY_MS)
  })

  const { data, error } = response
  const { costCenter } = useCostCenter()
  const hasData = data && (data.stock || data.today || data.reservations || data.recent)

  return (
    <div className="workspace">
      <section className="workspace-content dashboard">
        <header className="dashboard-header">
          <h1 className="visually-hidden">Dashboard</h1>
          <p className="dashboard-eyebrow">Cost center</p>
          <p className="dashboard-cost-center">{costCenterLabel(costCenter)}</p>
        </header>

        {error && (
          <div className="page-error" role="alert">
            {error}
            <Button variant="secondary" size="sm" onClick={() => setReloadKey((k) => k + 1)}>
              Try again
            </Button>
          </div>
        )}

        {!data && !error && <div className="table-empty">Loading the dashboard…</div>}

        {hasData && <StatTiles data={data} user={user} />}

        {data?.recent && <RecentEntries entries={data.recent} />}

        {data && !hasData && (
          <div className="table-card table-empty">
            <p>No pages are turned on for your account yet. Ask an admin to give you access.</p>
          </div>
        )}
      </section>
    </div>
  )
}

function StatTiles({ data, user }: { data: Dashboard; user: User | null }) {
  const { stock, today, reservations } = data
  const day = todayInputValue()
  // Today's IN or OUT entries on the Transactions page, for users who can open it.
  const todayEntries = (type: string) =>
    canAny(user, TRANSACTION_VIEW_PERMISSIONS) ? `/transactions?${new URLSearchParams({ type, from: day, to: day })}` : null
  const canFilterStock = can(user, 'viewItems') && can(user, 'viewItemStock')

  return (
    <div className="stat-tiles">
      {today && (
        <>
          <StatTile
            label={<><Badge kind="IN" /> Today</>}
            value={formatNumber(today.in)}
            detail="units received"
            to={todayEntries('IN')}
          />
          <StatTile
            label={<><Badge kind="OUT" /> Today</>}
            value={formatNumber(today.out)}
            detail="units released"
            to={todayEntries('OUT')}
          />
        </>
      )}
      {reservations && (
        <StatTile
          label="Pending reservations"
          value={formatNumber(reservations.pending)}
          detail={
            reservations.overdue > 0 ? (
              <span className="stat-status is-warning">
                <Icon src={alertIcon} tone="strong" size={14} />
                {formatNumber(reservations.overdue)} overdue
              </span>
            ) : reservations.dueToday > 0 ? (
              `${formatNumber(reservations.dueToday)} due today`
            ) : (
              'None overdue'
            )
          }
          to={reservations.overdue > 0 ? '/reservations?due=overdue' : '/reservations'}
        />
      )}
      {stock && (
        <StatTile
          label="Active items"
          value={formatNumber(stock.items)}
          detail={stock.outOfStock != null ? `${formatNumber(stock.outOfStock)} out of stock` : null}
          to={can(user, 'viewItems') ? (stock.outOfStock && canFilterStock ? '/items?stock=out' : '/items') : null}
        />
      )}
      {stock?.lowStock != null && (
        <StatTile
          label="Low stock"
          value={formatNumber(stock.lowStock)}
          detail={
            stock.lowStock > 0 ? (
              <span className="stat-status is-warning">
                <Icon src={alertIcon} tone="strong" size={14} />
                At or below their alert level
              </span>
            ) : (
              'None below their alert level'
            )
          }
          to={can(user, 'viewItems') ? '/items' : null}
        />
      )}
    </div>
  )
}

// label · value · detail. With `to`, the whole tile links to the page behind the number.
interface StatTileProps {
  label: ReactNode
  value: ReactNode
  detail?: ReactNode
  // The page behind the number, or null for no link.
  to?: string | null
}

function StatTile({ label, value, detail, to }: StatTileProps) {
  const body = (
    <>
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      {detail && <span className="stat-detail">{detail}</span>}
    </>
  )
  return to ? (
    <Link to={to} className="stat-tile is-link">
      {body}
    </Link>
  ) : (
    <div className="stat-tile">{body}</div>
  )
}

function RecentEntries({ entries }: { entries: NonNullable<Dashboard['recent']> }) {
  return (
    <section className="table-card dashboard-card" aria-labelledby="dashboard-recent">
      <header className="dashboard-card-header">
        <h2 id="dashboard-recent">Recent entries</h2>
        <Link to="/transactions" className="dashboard-card-link">
          View all
        </Link>
      </header>
      {entries.length === 0 ? (
        <p className="dashboard-empty">No transactions yet.</p>
      ) : (
        <ul className="recent-list">
          {entries.map((entry) => (
            <li key={entry._id}>
              <Badge kind={entry.type} />
              <div className="recent-item">
                <span className="recent-code">{entry.item?.code ?? 'Deleted item'}</span>
                <span className="recent-meta">
                  {[entry.item?.brand, formatDate(entry.date), entry.customerName].filter(Boolean).join(' · ')}
                </span>
              </div>
              <span className="recent-quantity">{formatNumber(entry.quantity)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
