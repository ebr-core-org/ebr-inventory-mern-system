import { createContext } from 'react'

export type Theme = 'light' | 'dark'

// What ThemeProvider shares.
export interface ThemeValue {
  theme: Theme
  setTheme: (value: Theme) => void
}

export const ThemeContext = createContext<ThemeValue | null>(null)
