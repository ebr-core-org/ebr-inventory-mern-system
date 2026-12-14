import { beforeEach, describe, expect, it, vi } from 'vitest'

// The module reads sessionStorage when it loads, so each test loads a fresh copy.
let views: typeof import('./rememberedViews')
beforeEach(async () => {
  sessionStorage.clear()
  vi.resetModules()
  views = await import('./rememberedViews')
})

describe('remembered views', () => {
  it("brings a list page back with its last filters, but on page 1", () => {
    views.rememberView('/items', '?brand=IZUMI&page=3')
    expect(views.viewPath('/items')).toBe('/items?brand=IZUMI')
  })

  it('links to the plain page when nothing was remembered or the filters were cleared', () => {
    expect(views.viewPath('/transactions')).toBe('/transactions')
    views.rememberView('/transactions', '?type=IN')
    views.rememberView('/transactions', '')
    expect(views.viewPath('/transactions')).toBe('/transactions')
  })

  it('only remembers the list pages', () => {
    views.rememberView('/reports/daily', '?date=2026-11-20')
    expect(views.viewPath('/reports/daily')).toBe('/reports/daily')
  })

  it('survives a page reload in the same window', async () => {
    views.rememberView('/activity', '?action=item.create')
    vi.resetModules()
    const reloaded = await import('./rememberedViews')
    expect(reloaded.viewPath('/activity')).toBe('/activity?action=item.create')
  })

  it('forgets everything on login and logout', async () => {
    views.rememberView('/items', '?stock=out')
    views.forgetViews()
    expect(views.viewPath('/items')).toBe('/items')
    vi.resetModules()
    expect((await import('./rememberedViews')).viewPath('/items')).toBe('/items')
  })

  it('starts empty when what was stored is broken', async () => {
    sessionStorage.setItem('ebr.views', '{not json')
    vi.resetModules()
    expect((await import('./rememberedViews')).viewPath('/items')).toBe('/items')
  })
})
