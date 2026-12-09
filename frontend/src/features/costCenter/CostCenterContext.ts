import { createContext } from 'react'
import type { CostCenter } from '../../api/types'

// What CostCenterProvider shares. costCenter is null for a user with no cost center.
export interface CostCenterValue {
  costCenter: CostCenter | null
  // The cost centers the user may pick (and transfer stock between).
  allowed: CostCenter[]
  canSwitch: boolean
  setCostCenter: (value: CostCenter) => void
}

export const CostCenterContext = createContext<CostCenterValue | null>(null)
