import type { Role } from '../api/types'

// Same roles as the API (backend models/User.js). admin: everything. Every other role:
// what their permissions allow, starting from the role's defaults (utils/permissions.js).
export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Admin',
  warehouse: 'Warehouse',
  encoder: 'Encoder',
  accounting: 'Accounting',
  sales: 'Sales',
  purchaser: 'Purchaser',
}
