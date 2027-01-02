import { describe, expect, it } from 'vitest'
import type { Role, User } from '../api/types'
import { PERMISSIONS, ROLE_DEFAULTS, can, canAny, permissionShortLabel, permissionsOf, togglePermission } from './permissions'

describe('permissions', () => {
  it('lets admins do everything, whatever their permission list says', () => {
    expect(can({ role: 'admin', permissions: [] }, 'reconcile')).toBe(true)
  })

  it("uses the user's own permissions when set", () => {
    const user: Pick<User, 'role' | 'permissions'> = { role: 'warehouse', permissions: ['viewItems'] }
    expect(can(user, 'viewItems')).toBe(true)
    expect(can(user, 'addTransactions')).toBe(false) // a warehouse default, but unticked
  })

  it("uses the role's defaults for accounts saved without permissions", () => {
    expect(permissionsOf({ role: 'encoder' })).toEqual(['viewItems', 'addItems', 'viewPricelist'])
    expect(can({ role: 'accounting' }, 'reconcile')).toBe(true)
    expect(can({ role: 'stranger' as Role }, 'viewItems')).toBe(false) // not a role
  })

  it('treats an empty list as no permissions, not the defaults', () => {
    expect(can({ role: 'warehouse', permissions: [] }, 'addTransactions')).toBe(false)
  })

  it('refuses when signed out', () => {
    expect(can(null, 'viewItems')).toBe(false)
  })

  it('canAny passes with any one of the permissions', () => {
    const user: Pick<User, 'role' | 'permissions'> = { role: 'warehouse', permissions: ['viewTransactionReport'] }
    expect(canAny(user, ['viewDailyReport', 'viewTransactionReport'])).toBe(true)
    expect(canAny(user, ['viewDailyReport'])).toBe(false)
    expect(canAny(user, [])).toBe(false)
  })

  it('only gives role defaults that are real permissions', () => {
    const known = PERMISSIONS.map((p) => p.value)
    for (const list of Object.values(ROLE_DEFAULTS)) for (const p of list) expect(known).toContain(p)
  })

  it('has a short label for each permission', () => {
    expect(permissionShortLabel('viewDailyReport')).toBe('Daily report')
    expect(permissionShortLabel('somethingNew')).toBe('somethingNew')
  })

  it('lets purchasers view items, and view and change prices, by default', () => {
    expect(permissionsOf({ role: 'purchaser' })).toEqual(['viewItems', 'viewPricelist', 'editPrices', 'viewPriceHistory'])
  })

  it('has a short label for each price permission', () => {
    expect(permissionShortLabel('viewPricelist')).toBe('Pricelist')
    expect(permissionShortLabel('editPrices')).toBe('Edit prices')
    expect(permissionShortLabel('viewPriceHistory')).toBe('Price history')
  })
})

describe('togglePermission', () => {
  it('ticks the pricelist along with changing prices or price history, which need it', () => {
    expect(togglePermission(['viewItems'], 'editPrices')).toEqual(['viewItems', 'viewPricelist', 'editPrices'])
    expect(togglePermission([], 'viewPriceHistory')).toEqual(['viewPricelist', 'viewPriceHistory'])
  })

  it("doesn't tick the pricelist twice", () => {
    expect(togglePermission(['viewPricelist'], 'viewPriceHistory')).toEqual(['viewPricelist', 'viewPriceHistory'])
  })

  it('unticks changing prices and price history along with the pricelist', () => {
    expect(togglePermission(['viewItems', 'viewPricelist', 'editPrices', 'viewPriceHistory'], 'viewPricelist')).toEqual(['viewItems'])
  })

  it('leaves the pricelist ticked when only changing prices is unticked', () => {
    expect(togglePermission(['viewPricelist', 'editPrices'], 'editPrices')).toEqual(['viewPricelist'])
  })

  it('ticks and unticks every other permission on its own', () => {
    expect(togglePermission(['viewItems'], 'viewItemStock')).toEqual(['viewItems', 'viewItemStock'])
    expect(togglePermission(['viewItems', 'viewItemStock'], 'viewItems')).toEqual(['viewItemStock'])
  })
})
