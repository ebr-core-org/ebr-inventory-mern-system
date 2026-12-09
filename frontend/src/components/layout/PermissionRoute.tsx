import { Navigate, Outlet } from 'react-router-dom'
import { useAuth } from '../../features/auth/useAuth'
import { canAny } from '../../utils/permissions'
import type { Permission } from '../../api/types'

// Pages for users with `permission` (or any of a list of them) only (see utils/permissions.js); others go back to their home page.
// Use inside <ProtectedRoute>, so `user` is always set here.
export default function PermissionRoute({ permission }: { permission: Permission | Permission[] }) {
  const { user } = useAuth()
  if (!canAny(user, ([] as Permission[]).concat(permission))) return <Navigate to="/" replace />

  return <Outlet />
}
