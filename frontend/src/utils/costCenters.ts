import type { CostCenter, User } from '../api/types'

// The warehouses, called cost centers in the code and the API (X-Cost-Center). The cost centers
// people see in the app are WAREHOUSE_GROUPS below. Keep in step with backend config/costCenters.ts.
export const COST_CENTERS: { value: CostCenter; label: string }[] = [
  { value: 'warehouse-1', label: 'Warehouse #1' },
  { value: 'servitek', label: 'Servitek (#2 - #7)' },
  { value: 'repair-shop', label: 'Repair shop' },
  { value: 'accessory-shop', label: 'Accessory shop' },
  { value: 'carlota', label: 'Carlota' },
  { value: 'ryan-peddling', label: 'Ryan Peddling' },
  { value: 'tyrepro', label: 'Tyrepro' },
]

// The short mark in the sidebar's badges, where the name doesn't fit. Each must be unique: two
// characters, as several names start with the same letter.
export const COST_CENTER_MARKS: Record<CostCenter, string> = {
  'warehouse-1': 'W1',
  servitek: 'SV',
  'repair-shop': 'RS',
  'accessory-shop': 'AS',
  carlota: 'CL',
  'ryan-peddling': 'RP',
  tyrepro: 'TP',
}

// The cost centers people see in the app, each with its warehouses. They only group the sidebar's
// warehouse card; the server doesn't know them. To add one, add it here. Every warehouse must be in
// exactly one, or it won't show in the card. The card lists them in COST_CENTERS order.
export const WAREHOUSE_GROUPS: { label: string; warehouses: CostCenter[] }[] = [
  { label: 'Servitek', warehouses: ['warehouse-1', 'servitek', 'repair-shop', 'accessory-shop', 'carlota', 'ryan-peddling'] },
  { label: 'Tyrepro', warehouses: ['tyrepro'] },
]

export const DEFAULT_COST_CENTER: CostCenter = 'servitek'

export const isCostCenter = (value: unknown): value is CostCenter => COST_CENTERS.some((c) => c.value === value)

export const costCenterLabel = (value: string | null | undefined): string => COST_CENTERS.find((c) => c.value === value)?.label ?? ''

// The cost centers a user may work in. Admins: every one. Everyone else: the ones an admin
// assigned (costCenters), or the single costCenter on accounts saved before that.
// Keep in step with backend config/costCenters.js.
export function userCostCenters(user: Pick<User, 'role' | 'costCenters' | 'costCenter'> | null | undefined): CostCenter[] {
  if (!user) return []
  if (user.role === 'admin') return COST_CENTERS.map((c) => c.value)
  if (user.costCenters?.length) return COST_CENTERS.map((c) => c.value).filter((value) => user.costCenters!.includes(value))
  return isCostCenter(user.costCenter) ? [user.costCenter] : []
}
