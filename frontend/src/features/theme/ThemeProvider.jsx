import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { ThemeContext } from './ThemeContext'

// The last choice, per PC. index.html reads the same key before first paint, so keep them in sync.
const STORAGE_KEY = 'ebr.theme'
const THEMES = ['light', 'dark']
const DARK_QUERY = '(prefers-color-scheme: dark)'

// null: nothing picked yet.
function loadChoice() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    return THEMES.includes(saved) ? saved : null
  } catch {
    return null
  }
}

function systemIsDark() {
  return typeof window.matchMedia === 'function' && window.matchMedia(DARK_QUERY).matches
}

// Light / dark theme. Follows the OS setting, live, until the user picks one. The theme is applied
// as data-theme on <html>; tokens.css holds the colours for each.
export default function ThemeProvider({ children }) {
  const [choice, setChoice] = useState(loadChoice)
  const [isSystemDark, setIsSystemDark] = useState(systemIsDark)
  const theme = choice ?? (isSystemDark ? 'dark' : 'light')

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined
    const query = window.matchMedia(DARK_QUERY)
    const onChange = (event) => setIsSystemDark(event.matches)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])

  // A layout effect, so the page never paints in the old theme after a switch.
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  const setTheme = useCallback((value) => {
    setChoice(value)
    try {
      localStorage.setItem(STORAGE_KEY, value)
    } catch {
      // Storage blocked: the choice lasts until the page reloads.
    }
  }, [])

  const value = useMemo(() => ({ theme, setTheme }), [theme, setTheme])

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}
