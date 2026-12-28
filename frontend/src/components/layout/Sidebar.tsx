import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { useAuth } from '../../features/auth/useAuth'
import { useCostCenter } from '../../features/costCenter/useCostCenter'
import { usePendingReservations } from '../../hooks/usePendingReservations'
import { viewPath } from '../../utils/rememberedViews'
import { REPORT_PERMISSIONS, TRANSACTION_VIEW_PERMISSIONS, canAny } from '../../utils/permissions'
import { COST_CENTERS, COST_CENTER_MARKS, WAREHOUSE_GROUPS, costCenterLabel } from '../../utils/costCenters'
import chevronIcon from '../../assets/icons/chevron-right-sm.svg'
import checkIcon from '../../assets/icons/check.svg'
import Icon from '../ui/Icon'
import type { CostCenter, Permission } from '../../api/types'
import './Sidebar.css'

// permission: who can open the page, one or a list of any (admins can open all; none = everyone); keep in step with the
// PermissionRoute/AdminRoute wrappers in App.tsx.
interface SidebarLink {
  to: string
  label: string
  // The sidebar-icon-* class (Sidebar.css).
  icon: string
  permission?: Permission | Permission[]
  adminOnly?: boolean
}

// Options for closing the cost center card.
type CloseOptions = { returnFocus?: boolean }

const LINKS: SidebarLink[] = [
  { to: '/', label: 'Dashboard', icon: 'dashboard' },
  { to: '/transactions', label: 'Transactions', icon: 'transactions', permission: TRANSACTION_VIEW_PERMISSIONS },
  { to: '/bis', label: 'BIS / BRR lookup', icon: 'bis', permission: TRANSACTION_VIEW_PERMISSIONS },
  { to: '/reservations', label: 'Reservations', icon: 'reservations', permission: 'addTransactions' },
  { to: '/items', label: 'Items', icon: 'items', permission: 'viewItems' },
  { to: '/reports', label: 'Reports', icon: 'reports', permission: REPORT_PERMISSIONS },
  { to: '/reconcile', label: 'Reconcile', icon: 'reconcile', permission: 'reconcile' },
  { to: '/activity', label: 'Activity', icon: 'activity', adminOnly: true },
  { to: '/users', label: 'User management', icon: 'users', adminOnly: true },
]

// Shows icons only, and expands over the page on hover or keyboard focus.
// Phones (below 768px, see Sidebar.css): a drawer that slides in while isOpen.
export default function Sidebar({ isOpen = false, onClose }: { isOpen?: boolean; onClose?: () => void }) {
  const { user: currentUser } = useAuth()
  // Only rendered inside <ProtectedRoute>, so someone is logged in.
  const user = currentUser!
  const { pathname, search } = useLocation()
  const links = LINKS.filter((link) => {
    if (link.adminOnly) return user.role === 'admin'
    return !link.permission || canAny(user, ([] as Permission[]).concat(link.permission))
  })
  const reservations = usePendingReservations({ enabled: links.some((link) => link.to === '/reservations') })
  const { costCenter, allowed, canSwitch, setCostCenter } = useCostCenter()
  const label = costCenterLabel(costCenter)
  const mark = costCenter ? COST_CENTER_MARKS[costCenter] : ''
  const [isPickerOpen, setIsPickerOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const pickerId = useId()
  const navRef = useRef<HTMLElement>(null)

  // Drawer open: start on the current page's link; Escape closes the drawer (before an open
  // side panel sees it, so only the drawer closes).
  useEffect(() => {
    if (!isOpen) return
    navRef.current?.querySelector<HTMLElement>('.sidebar-link.active')?.focus({ preventScroll: true })
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape' || document.querySelector('dialog[open]')) return
      // The cost center card handles its own Escape.
      if ((event.target as Element).closest?.('.cost-center-card')) return
      event.stopPropagation()
      onClose?.()
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [isOpen, onClose])

  function closePicker({ returnFocus = false }: CloseOptions = {}) {
    setIsPickerOpen(false)
    if (returnFocus) triggerRef.current?.focus()
  }

  return (
    <aside className={`sidebar ${isOpen ? 'is-open' : ''}`}>
      {/* Phones: tapping outside the open drawer closes it. */}
      {isOpen && <div className="sidebar-backdrop" aria-hidden="true" onClick={onClose} />}
      {/* Stays expanded while the cost center card is open, so the card stays beside it. */}
      <nav
        id="app-nav"
        ref={navRef}
        className={`sidebar-panel ${isPickerOpen ? 'is-pinned' : ''}`}
        aria-label="Main"
      >
        {/* Collapsed: the cost center's short mark. Expanded: its name, a button that opens the
            cost center card for users with several cost centers. */}
        {canSwitch ? (
          <button
            ref={triggerRef}
            type="button"
            className="sidebar-branch sidebar-branch-trigger"
            title={`Warehouse: ${label}`}
            aria-haspopup="true"
            aria-expanded={isPickerOpen}
            aria-controls={pickerId}
            onClick={() => setIsPickerOpen((open) => !open)}
          >
            <span className="sidebar-branch-mark" aria-hidden="true">
              {mark}
            </span>
            <span className="sidebar-branch-control sidebar-branch-name">
              <span className="visually-hidden">Warehouse: </span>
              {label}
            </span>
            <Icon src={chevronIcon} size={16} className="sidebar-branch-chevron" />
          </button>
        ) : (
          <div className="sidebar-branch" title={`Warehouse: ${label}`}>
            <span className="sidebar-branch-mark" aria-hidden="true">
              {mark}
            </span>
            <span className="sidebar-branch-control sidebar-branch-name">
              <span className="visually-hidden">Warehouse: </span>
              {label}
            </span>
          </div>
        )}

        {links.map((link) => (
          <NavLink
            key={link.to}
            // Back to the page with its last filters; the current page keeps its own URL.
            to={link.to === pathname ? pathname + search : viewPath(link.to)}
            // "/" matches every page, so only highlight it on the dashboard itself.
            end={link.to === '/'}
            className="sidebar-link"
            title={link.label}
            onClick={onClose}
            aria-label={
              link.to === '/reservations' && reservations.pending
                ? `${link.label}, ${reservations.pending} pending`
                : undefined
            }
          >
            <span className={`sidebar-icon sidebar-icon-${link.icon}`} aria-hidden="true" />
            <span className="sidebar-label">{link.label}</span>
            {link.to === '/reservations' && reservations.pending > 0 && (
              // Red while any reservation is past its needed-by date.
              <span className={`sidebar-badge ${reservations.overdue ? 'is-overdue' : ''}`} aria-hidden="true">
                {reservations.pending > 99 ? '99+' : reservations.pending}
              </span>
            )}
          </NavLink>
        ))}
      </nav>

      {isPickerOpen && (
        <CostCenterCard
          id={pickerId}
          value={costCenter}
          options={COST_CENTERS.filter((c) => allowed.includes(c.value))}
          triggerRef={triggerRef}
          onSelect={(value) => {
            setCostCenter(value)
            closePicker({ returnFocus: true })
          }}
          onClose={closePicker}
        />
      )}
    </aside>
  )
}

// The warehouse choices under their cost centers (WAREHOUSE_GROUPS), in a card beside the sidebar.
// A cost center's heading shows or hides its warehouses. Arrow keys move between headings and
// warehouses, Escape closes the card, and pressing outside it (except on its trigger) closes it too.
interface CostCenterCardProps {
  id: string
  value: CostCenter | null
  options: { value: CostCenter; label: string }[]
  triggerRef: RefObject<HTMLButtonElement | null>
  onSelect: (value: CostCenter) => void
  onClose: (options?: CloseOptions) => void
}

function CostCenterCard({ id, value, options, triggerRef, onSelect, onClose }: CostCenterCardProps) {
  const cardRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  // Only the cost centers with a warehouse the user may pick.
  const groups = WAREHOUSE_GROUPS.map(({ label, warehouses }) => ({
    label,
    options: options.filter((c) => warehouses.includes(c.value)),
  })).filter((group) => group.options.length)
  // The labels of the expanded ones. The card starts over each time it opens.
  const [expanded, setExpanded] = useState(() =>
    groups.filter((group) => group.options.some((c) => c.value === value)).map((group) => group.label),
  )

  function toggleGroup(label: string) {
    setExpanded((labels) => (labels.includes(label) ? labels.filter((l) => l !== label) : [...labels, label]))
  }

  // Start on the current warehouse.
  useEffect(() => {
    cardRef.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus()
  }, [])

  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })
  useEffect(() => {
    function handlePointerDown(event: PointerEvent) {
      const target = event.target as Node
      if (cardRef.current?.contains(target) || triggerRef.current?.contains(target)) return
      onCloseRef.current()
    }
    document.addEventListener('pointerdown', handlePointerDown)
    return () => document.removeEventListener('pointerdown', handlePointerDown)
  }, [triggerRef])

  function handleKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      // Stop here so an open side panel doesn't also close.
      event.stopPropagation()
      onClose({ returnFocus: true })
      return
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const items = [...cardRef.current!.querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemradio"]')]
    const index = items.indexOf(document.activeElement as HTMLElement)
    const next = (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
    items[next].focus()
  }

  return (
    <div id={id} ref={cardRef} className="cost-center-card" onKeyDown={handleKeyDown}>
      <div className="cost-center-card-header">
        <p id={titleId} className="cost-center-card-title">
          Warehouses
        </p>
        <p className="cost-center-card-hint">Pages show this warehouse's items and transactions.</p>
      </div>
      <div role="menu" aria-labelledby={titleId}>
        {groups.map((group) => {
          const isExpanded = expanded.includes(group.label)
          return (
            <div key={group.label} role="group" aria-label={group.label}>
              <button
                type="button"
                role="menuitem"
                aria-expanded={isExpanded}
                className="cost-center-group"
                onClick={() => toggleGroup(group.label)}
              >
                <span className="cost-center-option-label">{group.label}</span>
                <Icon src={chevronIcon} size={16} className="cost-center-group-chevron" />
              </button>
              {isExpanded &&
                group.options.map((c) => (
                  <button
                    key={c.value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={c.value === value}
                    className="cost-center-option"
                    onClick={() => (c.value === value ? onClose({ returnFocus: true }) : onSelect(c.value))}
                  >
                    <span className="cost-center-option-mark" aria-hidden="true">
                      {COST_CENTER_MARKS[c.value]}
                    </span>
                    <span className="cost-center-option-label">{c.label}</span>
                    {c.value === value && <Icon src={checkIcon} tone="success" size={16} />}
                  </button>
                ))}
            </div>
          )
        })}
      </div>
    </div>
  )
}
