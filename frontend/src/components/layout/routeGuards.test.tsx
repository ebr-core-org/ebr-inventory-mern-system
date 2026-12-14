import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import type { Permission, User } from '../../api/types'
import { AuthContext, type AuthValue } from '../../features/auth/AuthContext'
import AdminRoute from './AdminRoute'
import PermissionRoute from './PermissionRoute'
import ProtectedRoute from './ProtectedRoute'

function LoginStub() {
  const location = useLocation()
  return <p>Login page (back to {location.state?.from?.pathname ?? 'nowhere'})</p>
}

// The app's route guards (App.tsx), with simple pages behind them.
function renderAt(path: string, { user = null, isLoading = false }: { user?: User | null; isLoading?: boolean } = {}) {
  render(
    // The guards only read user and isLoading.
    <AuthContext.Provider value={{ user, isLoading } as AuthValue}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/login" element={<LoginStub />} />
          <Route element={<ProtectedRoute />}>
            <Route path="/" element={<p>Home page</p>} />
            <Route element={<PermissionRoute permission={['viewDailyReport', 'viewTransactionReport']} />}>
              <Route path="/reports" element={<p>Reports page</p>} />
            </Route>
            <Route element={<PermissionRoute permission="reconcile" />}>
              <Route path="/reconcile" element={<p>Reconcile page</p>} />
            </Route>
            <Route element={<AdminRoute />}>
              <Route path="/users" element={<p>Users page</p>} />
            </Route>
          </Route>
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  )
}

// Just the fields the guards read.
const warehouse = (permissions: Permission[]) => ({ role: 'warehouse', name: 'Wendy', permissions }) as User
const admin = { role: 'admin', name: 'Ana', permissions: [] } as unknown as User

describe('signing in', () => {
  it('waits while the session is being restored', () => {
    renderAt('/reports', { isLoading: true })
    expect(screen.getByText('Loading…')).toBeInTheDocument()
    expect(screen.queryByText(/Login page/)).not.toBeInTheDocument()
  })

  it('sends signed-out users to the login page, remembering where they were going', () => {
    renderAt('/reports')
    expect(screen.getByText('Login page (back to /reports)')).toBeInTheDocument()
  })

  it('lets signed-in users in', () => {
    renderAt('/', { user: warehouse([]) })
    expect(screen.getByText('Home page')).toBeInTheDocument()
  })
})

describe('pages behind a permission', () => {
  it('opens with any one of the listed permissions', () => {
    renderAt('/reports', { user: warehouse(['viewTransactionReport']) })
    expect(screen.getByText('Reports page')).toBeInTheDocument()
  })

  it('sends users without it back to the home page', () => {
    renderAt('/reconcile', { user: warehouse(['viewDailyReport']) })
    expect(screen.getByText('Home page')).toBeInTheDocument()
  })

  it("uses the role's defaults for accounts saved without permissions", () => {
    renderAt('/reconcile', { user: { role: 'accounting', name: 'Acc' } as User })
    expect(screen.getByText('Reconcile page')).toBeInTheDocument()
  })

  it('always opens for admins', () => {
    renderAt('/reconcile', { user: admin })
    expect(screen.getByText('Reconcile page')).toBeInTheDocument()
  })
})

describe('admin-only pages', () => {
  it('open for admins', () => {
    renderAt('/users', { user: admin })
    expect(screen.getByText('Users page')).toBeInTheDocument()
  })

  it('send everyone else back to the home page, whatever their permissions', () => {
    renderAt('/users', { user: warehouse(['addTransactions', 'viewItems', 'reconcile']) })
    expect(screen.getByText('Home page')).toBeInTheDocument()
  })
})
