import { useCallback, useEffect, useState } from 'react'

import { applyTheme, getInitialTheme, persistTheme, type Theme } from '../lib/theme'

export function useTheme(): { theme: Theme; toggleTheme: () => void } {
  const [theme, setTheme] = useState<Theme>(getInitialTheme)

  useEffect(() => {
    applyTheme(theme)
  }, [theme])

  // No prefers-color-scheme listener: dark is the default and only the stored
  // value or the toggle changes the theme.

  const toggleTheme = useCallback(() => {
    setTheme((current) => {
      const next: Theme = current === 'dark' ? 'light' : 'dark'
      persistTheme(next)
      return next
    })
  }, [])

  return { theme, toggleTheme }
}
