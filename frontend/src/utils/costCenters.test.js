import { describe, expect, it } from 'vitest'
import { COST_CENTERS, costCenterLabel, isCostCenter, userCostCenters } from './costCenters'

describe('cost centers', () => {
  it('knows the five cost centers and their labels', () => {
    expect(COST_CENTERS.map((c) => c.value)).toEqual(['warehouse-1', 'servitek', 'repair-shop', 'accessory-shop', 'carlota'])
    expect(costCenterLabel('servitek')).toBe('Servitek (#2 - #7)')
    expect(costCenterLabel('mars')).toBe('')
    expect(isCostCenter('carlota')).toBe(true)
    expect(isCostCenter('Carlota')).toBe(false)
  })
})

describe('userCostCenters', () => {
  it('gives admins every cost center', () => {
    expect(userCostCenters({ role: 'admin', costCenters: ['servitek'] })).toHaveLength(5)
  })

  it('gives others their assigned ones, in the usual order, ignoring unknown values', () => {
    expect(userCostCenters({ role: 'warehouse', costCenters: ['carlota', 'mars', 'servitek'] })).toEqual(['servitek', 'carlota'])
  })

  it('falls back to the single costCenter of older accounts', () => {
    expect(userCostCenters({ role: 'warehouse', costCenter: 'repair-shop' })).toEqual(['repair-shop'])
    expect(userCostCenters({ role: 'warehouse', costCenters: [], costCenter: 'repair-shop' })).toEqual(['repair-shop'])
    expect(userCostCenters({ role: 'warehouse', costCenter: 'mars' })).toEqual([])
  })

  it('gives nobody nothing', () => {
    expect(userCostCenters(null)).toEqual([])
  })
})
