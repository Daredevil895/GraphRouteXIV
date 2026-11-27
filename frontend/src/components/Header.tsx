import { useTranslation } from 'react-i18next'

import { useTheme } from '../hooks/useTheme'
import { LANGUAGES, persistLanguage, type Language } from '../i18n/languages'
import { MoonIcon, SunIcon } from './Icons'
import styles from './Header.module.css'

interface HeaderProps {
  patch: string | null
}

export function Header({ patch }: HeaderProps) {
  const { t, i18n } = useTranslation()
  const { theme, toggleTheme } = useTheme()

  const onLanguageChange = (language: string) => {
    const next = language as Language
    void i18n.changeLanguage(next)
    persistLanguage(next)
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
            <span className={styles.tagline}>{t('app.tagline')}</span>
          </span>
        </div>

        <div className={styles.actions}>
          {patch ? (
            <span className={`badge ${styles.patch}`}>{t('footer.patch', { patch })}</span>
          ) : null}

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
