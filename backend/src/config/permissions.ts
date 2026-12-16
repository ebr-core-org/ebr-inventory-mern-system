// What a warehouse user or encoder may do, ticked per account on User management. Admins can
// do everything and have none stored. Keep in step with frontend utils/permissions.ts.
export type Permission =
  | 'addTransactions'
  | 'viewTransactions'
  | 'viewDailyReport'
  | 'viewTransactionReport'
  | 'viewItems'
  | 'viewItemStock'
  | 'addItems'
  | 'editItems'
  | 'editTransactions'
  | 'rollbackTransactions'
  | 'reconcile';

export const PERMISSIONS: { value: Permission; label: string }[] = [
  { value: 'addTransactions', label: 'Allow user to add transactions' },
  { value: 'viewTransactions', label: 'Allow user to view the Transactions page (read-only)' },
  { value: 'viewDailyReport', label: 'Allow user to view the daily report' },
  { value: 'viewTransactionReport', label: 'Allow user to view the transaction report' },
  { value: 'viewItems', label: 'Allow user to open the Items page' },
  { value: 'viewItemStock', label: 'Allow user to see stock details (stock filter, last transaction) on the Items page' },
  { value: 'addItems', label: 'Allow user to add items' },
  { value: 'editItems', label: 'Allow user to edit item details on the Items page' },
  { value: 'editTransactions', label: 'Allow user to edit transactions' },
  { value: 'rollbackTransactions', label: 'Allow user to roll back transactions' },
  { value: 'reconcile', label: 'Allow user to reconcile items and export their transactions' },
];
export const PERMISSION_VALUES = PERMISSIONS.map((p) => p.value);

// Ticked when an admin picks the role; the admin can change them after.
export const ROLE_DEFAULTS: Record<string, Permission[]> = {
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
  ],
  encoder: ['viewItems', 'addItems'],
  accounting: ['reconcile'],
  sales: ['viewItems'],
};

export const defaultPermissions = (role: string): Permission[] => [...(ROLE_DEFAULTS[role] ?? [])];
export const isPermission = (value: unknown): value is Permission => (PERMISSION_VALUES as unknown[]).includes(value);

// Accounts saved before permissions existed have none stored and get their role's defaults
// (until scripts/migrate-permissions.ts runs).
interface PermissionUser {
  role?: string;
  permissions?: string[] | null;
}

export function can(user: PermissionUser | null | undefined, permission: string): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  return (user.permissions ?? defaultPermissions(user.role!)).includes(permission);
}

