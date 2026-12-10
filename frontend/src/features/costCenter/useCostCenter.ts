import { useContext } from 'react'
import { CostCenterContext, type CostCenterValue } from './CostCenterContext'

// { costCenter, allowed, canSwitch, setCostCenter }
export function useCostCenter(): CostCenterValue {
  const ctx = useContext(CostCenterContext)
  if (!ctx) throw new Error('useCostCenter must be used inside <CostCenterProvider>')
  return ctx
}
