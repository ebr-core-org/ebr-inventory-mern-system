import { describe, expect, it } from 'vitest'
// 'mars' stands for a value that isn't a cost center (old or mistyped data).
import type { CostCenter } from '../api/types'
import { COST_CENTERS, COST_CENTER_MARKS, WAREHOUSE_GROUPS, costCenterLabel, isCostCenter, userCostCenters } from './costCenters'

describe('cost centers', () => {
  it('knows the seven cost centers and their labels', () => {
    expect(COST_CENTERS.map((c) => c.value)).toEqual([
      'warehouse-1',
      'servitek',
      'repair-shop',
      'accessory-shop',
      'carlota',
      'ryan-peddling',
      'tyrepro',
    ])
    expect(costCenterLabel('servitek')).toBe('Servitek (#2 - #7)')
    expect(costCenterLabel('mars')).toBe('')
    expect(isCostCenter('carlota')).toBe(true)
    expect(isCostCenter('Carlota')).toBe(false)
  })

  it('gives each one its own two-character mark', () => {
    const marks = COST_CENTERS.map((c) => COST_CENTER_MARKS[c.value])
    expect(new Set(marks).size).toBe(COST_CENTERS.length)
    for (const mark of marks) expect(mark).toMatch(/^[A-Z][A-Z0-9]$/)
  })
})

describe('warehouse groups', () => {
  it('put the warehouses under Servitek and Tyrepro', () => {
    expect(WAREHOUSE_GROUPS).toEqual([
      { label: 'Servitek', warehouses: ['warehouse-1', 'servitek', 'repair-shop', 'accessory-shop', 'carlota', 'ryan-peddling'] },
      { label: 'Tyrepro', warehouses: ['tyrepro'] },
    ])
  })

  // One in no group would be missing from the sidebar's card.
  it('hold every warehouse exactly once', () => {
    const grouped = WAREHOUSE_GROUPS.flatMap((group) => group.warehouses)
    expect([...grouped].sort()).toEqual(COST_CENTERS.map((c) => c.value).sort())
  })
})

describe('userCostCenters', () => {
  it('gives admins every cost center', () => {
    expect(userCostCenters({ role: 'admin', costCenters: ['servitek'] })).toHaveLength(7)
  })

  it('gives others their assigned ones, in the usual order, ignoring unknown values', () => {
    expect(userCostCenters({ role: 'warehouse', costCenters: ['carlota', 'mars' as CostCenter, 'servitek'] })).toEqual(['servitek', 'carlota'])
  })

  it('falls back to the single costCenter of older accounts', () => {
    expect(userCostCenters({ role: 'warehouse', costCenter: 'repair-shop' })).toEqual(['repair-shop'])
    expect(userCostCenters({ role: 'warehouse', costCenters: [], costCenter: 'repair-shop' })).toEqual(['repair-shop'])
    expect(userCostCenters({ role: 'warehouse', costCenter: 'mars' as CostCenter })).toEqual([])
  })

  it('gives nobody nothing', () => {
    expect(userCostCenters(null)).toEqual([])
  })
})
