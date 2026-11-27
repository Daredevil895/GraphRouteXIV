import { useCallback, useEffect, useState } from 'react'

import { applyTheme, getInitialTheme, getSystemTheme, persistTheme, type Theme } from '../lib/theme'

export function useTheme(): { theme: Theme; toggleTheme: () => void } {
  const [theme, setTheme] = useState<Theme>(getInitialTheme)

  useEffect(() => {
    applyTheme(theme)
  }, [theme])

  useEffect(() => {
    let stored: string | null = null
    try {
      stored = localStorage.getItem('ffxiv-market.theme')
    } catch {
      stored = null
    }
    if (stored === 'light' || stored === 'dark') {
      return
    }

    const media = window.matchMedia('(prefers-color-scheme: light)')
    const onChange = () => setTheme(getSystemTheme())
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  const toggleTheme = useCallback(() => {
    setTheme((current) => {
      const next: Theme = current === 'dark' ? 'light' : 'dark'
      persistTheme(next)
      return next
    })
  }, [])

  return { theme, toggleTheme }
}
