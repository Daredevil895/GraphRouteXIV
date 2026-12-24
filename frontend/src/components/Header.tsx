import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { AppView } from '../App'
import { useTheme } from '../hooks/useTheme'
import { LANGUAGES, persistLanguage, type Language } from '../i18n/languages'
import { MoonIcon, SunIcon } from './Icons'
import styles from './Header.module.css'

const FONT_SCALES = [0.9, 1, 1.1, 1.25] as const
const FONT_SCALE_KEY = 'ffxiv-market.fontScale'

function readFontScale(): number {
  try {
    const stored = Number(localStorage.getItem(FONT_SCALE_KEY))
    return FONT_SCALES.find((scale) => scale === stored) ?? 1
  } catch {
    return 1
  }
}

interface HeaderProps {
  patch: string | null
  view: AppView
  onViewChange: (view: AppView) => void
}

export function Header({ patch, view, onViewChange }: HeaderProps) {
  const { t, i18n } = useTranslation()
  const { theme, toggleTheme } = useTheme()
  const [fontScale, setFontScale] = useState(readFontScale)

  const onLanguageChange = (language: string) => {
    const next = language as Language
    void i18n.changeLanguage(next)
    persistLanguage(next)
  }

  const onFontScaleChange = (value: string) => {
    const scale = Number(value)
    setFontScale(scale)
    document.documentElement.style.setProperty('--font-scale', String(scale))
    try {
      localStorage.setItem(FONT_SCALE_KEY, String(scale))
    } catch {
      // Ignore storage failures.
    }
  }

  return (
    <header className={styles.header}>
      <div className={styles.inner}>
        <div className={styles.brand}>
          <span className={styles.mark} aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
              <path d="M3 14V8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              <path d="M9 14V4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              <path d="M15 14v-4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </span>
          <span className={styles.brandText}>
            <span className={styles.title}>{t('app.name')}</span>
          </span>
          {patch ? (
            <span className={`badge ${styles.patch}`}>{t('footer.patch', { patch })}</span>
          ) : null}
        </div>

        <nav className={styles.tabs} aria-label={t('nav.label')}>
          <button
            type="button"
            className={`${styles.tab}${view === 'planner' ? ` ${styles.tabActive}` : ''}`}
            aria-current={view === 'planner' ? 'page' : undefined}
            onClick={() => onViewChange('planner')}
          >
            {t('nav.planner')}
          </button>
          <button
            type="button"
            className={`${styles.tab}${view === 'help' ? ` ${styles.tabActive}` : ''}`}
            aria-current={view === 'help' ? 'page' : undefined}
            onClick={() => onViewChange('help')}
          >
            {t('nav.help')}
          </button>
        </nav>

        <div className={styles.actions}>
          <select
            className={`select ${styles.lang}`}
            aria-label={t('header.textSize')}
            value={fontScale}
            onChange={(event) => onFontScaleChange(event.target.value)}
          >
            {FONT_SCALES.map((scale) => (
              <option key={scale} value={scale}>
                {Math.round(scale * 100)}%
              </option>
            ))}
          </select>

          <select
            className={`select ${styles.lang}`}
            aria-label={t('header.language')}
            value={i18n.language}
            onChange={(event) => onLanguageChange(event.target.value)}
          >
            {LANGUAGES.map((language) => (
              <option key={language.code} value={language.code}>
                {language.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            className="btn btnIcon"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? t('header.themeLight') : t('header.themeDark')}
            title={theme === 'dark' ? t('header.themeLight') : t('header.themeDark')}
          >
            {theme === 'dark' ? <SunIcon size={18} /> : <MoonIcon size={18} />}
          </button>
        </div>
      </div>
    </header>
  )
}
