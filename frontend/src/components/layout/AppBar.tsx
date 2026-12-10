import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import Button from '../ui/Button'
import Icon from '../ui/Icon'
import Logo from '../ui/Logo'
import logoutIcon from '../../assets/icons/logout.svg'
import chevronIcon from '../../assets/icons/chevron-down-sm.svg'
import userPlusIcon from '../../assets/icons/user-plus.svg'
import { useAuth } from '../../features/auth/useAuth'
import ThemeToggle from '../../features/theme/ThemeToggle'
import { ROLE_LABELS } from '../../utils/roles'
import { useClickOutside } from '../../hooks/useClickOutside'
import './AppBar.css'

function initials(name: string) {
  const parts = name.trim().split(/\s+/)
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts.at(-1)![0] : (parts[0]?.[1] ?? ''))).toUpperCase()
}

// Phones only (CSS shows it below 768px): opens the sidebar as a drawer.
function MenuIcon({ isOpen }: { isOpen: boolean }) {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      {isOpen ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
    </svg>
  )
}

interface AppBarProps {
  isNavOpen?: boolean
  onMenuClick?: () => void
  // Called when a link or menu item leaves the page (closes the phone drawer).
  onNavigate?: () => void
}

export default function AppBar({ isNavOpen = false, onMenuClick, onNavigate }: AppBarProps) {
  const { user: currentUser, logout } = useAuth()
  // Only rendered inside <ProtectedRoute>, so someone is logged in.
  const user = currentUser!
  const [isLoggingOut, setIsLoggingOut] = useState(false)
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const menuId = useId()
  const menuRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const navigate = useNavigate()
  const { pathname } = useLocation()

  useClickOutside(menuRef, isMenuOpen, () => setIsMenuOpen(false))

  function handleMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Escape' || !isMenuOpen) return
    // Stop here so an open side panel doesn't also close.
    event.stopPropagation()
    setIsMenuOpen(false)
    triggerRef.current?.focus()
  }

  async function handleLogout() {
    setIsLoggingOut(true)
    await logout()
  }

  return (
    <header className="app-bar">
      <div className="app-bar-start">
        <button
          type="button"
          className="app-bar-menu"
          aria-label={isNavOpen ? 'Close menu' : 'Open menu'}
          aria-expanded={isNavOpen}
          aria-controls="app-nav"
          onClick={onMenuClick}
        >
          <MenuIcon isOpen={isNavOpen} />
        </button>
        <Link to="/" className="app-bar-brand" onClick={onNavigate}>
          <Logo size="sm" />
          <span>EBR Inventory System</span>
        </Link>
      </div>

      <div className="app-bar-user">
        <ThemeToggle />
        <div className="profile-menu" ref={menuRef} onKeyDown={handleMenuKeyDown}>
          <button
            ref={triggerRef}
            type="button"
            className="profile-menu-trigger"
            aria-haspopup="true"
            aria-expanded={isMenuOpen}
            aria-controls={menuId}
            onClick={() => setIsMenuOpen((open) => !open)}
          >
            <span className="app-bar-avatar" aria-hidden="true">
              {initials(user.name)}
            </span>
            <span className="app-bar-user-name">{user.name}</span>
            <Icon src={chevronIcon} size={16} className="profile-menu-chevron" />
          </button>

          {isMenuOpen && (
            <div id={menuId} className="profile-menu-popover">
              <div className="profile-menu-header">
                <p className="profile-menu-name">{user.name}</p>
                <p className="profile-menu-role">{ROLE_LABELS[user.role] ?? user.role}</p>
              </div>
              {user.role === 'admin' && pathname !== '/users/new' && (
                <Button
                  variant="ghost"
                  block
                  className="profile-menu-item"
                  onClick={() => {
                    setIsMenuOpen(false)
                    onNavigate?.()
                    navigate('/users/new')
                  }}
                >
                  <Icon src={userPlusIcon} />
                  Create user
                </Button>
              )}
              <Button variant="ghost" block className="profile-menu-item" onClick={handleLogout} isLoading={isLoggingOut}>
                {!isLoggingOut && <Icon src={logoutIcon} />}
                Log out
              </Button>
            </div>
          )}
        </div>
      </div>
    </header>
  )
}
