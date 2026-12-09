import type { CostCenter, User } from '../api/types'

// The cost centers (branches). Keep in step with backend config/costCenters.js.Cost centers
export const COST_CENTERS: { value: CostCenter; label: string }[] = [
  { value: 'warehouse-1', label: 'Warehouse #1' },
  { value: 'servitek', label: 'Servitek (#2 - #7)' },
  { value: 'repair-shop', label: 'Repair shop' },
  { value: 'accessory-shop', label: 'Accessory shop' },
  { value: 'carlota', label: 'Carlota' },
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
