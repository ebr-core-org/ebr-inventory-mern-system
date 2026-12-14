import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ThemeProvider from './ThemeProvider'
import ThemeToggle from './ThemeToggle'

const renderToggle = () =>
  render(
    <ThemeProvider>
      <ThemeToggle />
    </ThemeProvider>,
  )
const switchTo = (theme: string) => userEvent.setup().click(screen.getByRole('button', { name: `Switch to ${theme} mode` }))
const pageTheme = () => document.documentElement.dataset.theme

// The computer's own light / dark setting (jsdom has no matchMedia).
type Listener = (event: { matches: boolean }) => void
let setComputerDark: (matches: boolean) => void
function fakeComputer(isDark: boolean) {
  const listeners = new Set<Listener>()
  const query = {
    matches: isDark,
    addEventListener: (_: string, listener: Listener) => listeners.add(listener),
    removeEventListener: (_: string, listener: Listener) => listeners.delete(listener),
  }
  vi.stubGlobal('matchMedia', () => query)
  setComputerDark = (matches) => {
    query.matches = matches
    listeners.forEach((listener) => listener({ matches }))
  }
}

beforeEach(() => {
  localStorage.clear()
  fakeComputer(false)
})
afterEach(() => {
  vi.unstubAllGlobals()
  delete document.documentElement.dataset.theme
})

describe('ThemeProvider', () => {
  it('uses the saved choice over the computer setting', () => {
    localStorage.setItem('ebr.theme', 'dark')
    renderToggle()
    expect(pageTheme()).toBe('dark')
  })

  // 'system' was a choice in an earlier version.
  it.each([null, 'system', 'purple'])('follows the computer when the saved choice is %s', (saved) => {
    if (saved) localStorage.setItem('ebr.theme', saved)
    fakeComputer(true)
    renderToggle()
    expect(pageTheme()).toBe('dark')
  })

  it('follows the computer live until a theme is picked', async () => {
    renderToggle()
    expect(pageTheme()).toBe('light')
    act(() => setComputerDark(true))
    expect(pageTheme()).toBe('dark')

    await switchTo('light')
    act(() => setComputerDark(false))
    act(() => setComputerDark(true))
    expect(pageTheme()).toBe('light')
  })

  it('switches the page and remembers the choice', async () => {
    renderToggle()
    await switchTo('dark')
    expect(pageTheme()).toBe('dark')
    expect(localStorage.getItem('ebr.theme')).toBe('dark')
  })

  it('still switches when browser storage is blocked', async () => {
    const blocked = () => {
      throw new Error('blocked')
    }
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked })
    renderToggle()
    await switchTo('dark')
    expect(pageTheme()).toBe('dark')
  })
})
