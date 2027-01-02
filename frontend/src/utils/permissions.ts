import type { Permission, Role, User } from '../api/types'

// What a warehouse user or encoder may do, ticked per account on User management. Admins can
// do everything. Keep in step with backend config/permissions.js.
// short: for User management rows and the Activity log. requires: a permission this one is no use
// without, ticked and unticked with it (togglePermission).
export interface PermissionInfo {
  value: Permission
  label: string
  short: string
  hint?: string
  requires?: Permission
}

// The fields of a user that decide what they may do.
type PermissionHolder = Pick<User, 'role' | 'permissions'>

export const PERMISSIONS: PermissionInfo[] = [
  {
    value: 'addTransactions',
    label: 'Allow user to add transactions',
    short: 'Add transactions',
    hint: 'Transactions, Reservations and receiving reports',
  },
  {
    value: 'viewTransactions',
    label: 'Allow user to view the Transactions page',
    short: 'View transactions',
    hint: 'Read-only: no adding, reservations or stock transfers',
  },
  { value: 'viewDailyReport', label: 'Allow user to view the daily report', short: 'Daily report' },
  { value: 'viewTransactionReport', label: 'Allow user to view the transaction report', short: 'Transaction report' },
  { value: 'viewItems', label: 'Allow user to open the Items page', short: 'Items page' },
  {
    value: 'viewItemStock',
    label: 'Allow user to see stock details on the Items page',
    short: 'Item stock details',
    hint: 'Stock filter and last transaction',
  },
  { value: 'addItems', label: 'Allow user to add items', short: 'Add items' },
  {
    value: 'editItems',
    label: 'Allow user to edit items',
    short: 'Edit items',
    hint: 'Item details on the Items page; not archive or restore',
  },
  { value: 'editTransactions', label: 'Allow user to edit transactions', short: 'Edit transactions' },
  { value: 'rollbackTransactions', label: 'Allow user to roll back transactions', short: 'Roll back transactions' },
  {
    value: 'reconcile',
    label: 'Allow user to reconcile items',
    short: 'Reconcile',
    hint: "Search an item and export its transactions to Excel",
  },
  {
    value: 'viewPricelist',
    label: 'Allow user to open the Pricelist',
    short: 'Pricelist',
    hint: 'Also shows prices on the Items page',
  },
  {
    value: 'editPrices',
    label: 'Allow user to change prices',
    short: 'Edit prices',
    hint: 'Prices, promo, fitment and additional details; also ticks the Pricelist',
    requires: 'viewPricelist',
  },
  {
    value: 'viewPriceHistory',
    label: 'Allow user to view price history',
    short: 'Price history',
    hint: 'Who changed a price, and when; also ticks the Pricelist',
    requires: 'viewPricelist',
  },
]

// Ticked when an admin picks the role; the admin can change them after.
export const ROLE_DEFAULTS: Record<Role, Permission[]> = {
  admin: [],
  warehouse: [
    'addTransactions',
    'viewDailyReport',
    'viewTransactionReport',
    'viewItems',
    'addItems',
    'editItems',
    'editTransactions',
    'rollbackTransactions',
    'viewPricelist',
  ],
  encoder: ['viewItems', 'addItems', 'viewPricelist'],
  accounting: ['reconcile', 'viewPricelist'],
  sales: ['viewItems', 'viewPricelist'],
  purchaser: ['viewItems', 'viewPricelist', 'editPrices', 'viewPriceHistory'],
}

export const permissionsOf = (user: PermissionHolder): Permission[] => user.permissions ?? ROLE_DEFAULTS[user.role] ?? []

export function can(user: PermissionHolder | null | undefined, permission: Permission): boolean {
  if (!user) return false
  if (user.role === 'admin') return true
  return permissionsOf(user).includes(permission)
}

// True when the user has at least one of `permissions`.
export const canAny = (user: PermissionHolder | null | undefined, permissions: Permission[]): boolean => permissions.some((p) => can(user, p))

// The ticked permissions after clicking `permission`: ticking one also ticks what it requires, and
// unticking one also unticks those that require it.
export function togglePermission(value: Permission[], permission: Permission): Permission[] {
  const requirementOf = (p: Permission) => PERMISSIONS.find((info) => info.value === p)?.requires
  if (value.includes(permission)) return value.filter((p) => p !== permission && requirementOf(p) !== permission)
  const required = requirementOf(permission)
  return [...value, ...(required && !value.includes(required) ? [required] : []), permission]
}

// The Transactions page opens with either; only addTransactions can add or change entries there.
export const TRANSACTION_VIEW_PERMISSIONS: Permission[] = ['addTransactions', 'viewTransactions']

// Each report has its own permission; the Reports page opens for users with any of them.
export const REPORT_PERMISSIONS: Permission[] = ['viewDailyReport', 'viewTransactionReport']

export const permissionShortLabel = (value: string): string => PERMISSIONS.find((p) => p.value === value)?.short ?? value
