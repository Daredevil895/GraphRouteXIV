import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'

import { Header } from './components/Header'
import { ResultsPanel } from './features/results/ResultsPanel'
import { SearchPanel } from './features/search/SearchPanel'
import { SettingsPanel } from './features/settings/SettingsPanel'
import { TargetsPanel } from './features/targets/TargetsPanel'
import { disposeSolverWorker } from './solver/client'
import { usePlannerStore } from './store/planner'
import styles from './App.module.css'

export default function App() {
  const { t } = useTranslation()

  const loadMeta = usePlannerStore((state) => state.loadMeta)
  const patch = usePlannerStore((state) => state.meta?.patch ?? null)

  useEffect(() => {
    void loadMeta()
  }, [loadMeta])

  useEffect(() => {
    // The worker (and its 3.6 MB WASM module) lives with the app; terminate it
    // only when the app itself unmounts.
    return () => disposeSolverWorker()
  }, [])

  return (
    <div className={styles.app}>
      <a className={styles.skipLink} href="#content">
        {t('app.skipToContent')}
      </a>
      <Header patch={patch} />

      <main id="content" tabIndex={-1} className={styles.main}>
        <aside className={styles.sidebar}>
          <SearchPanel />
          <TargetsPanel />
          <SettingsPanel />
        </aside>

        <section className={styles.content}>
          <ResultsPanel />
        </section>
      </main>

      <footer className={styles.footer}>
        <div className={styles.footerInner}>
          <span>{t('footer.disclaimer')}</span>
          <span>{t('footer.data')}</span>
          <span>
            <a
              className={styles.footerLink}
              href="/privacy.html"
              target="_blank"
              rel="noopener noreferrer"
            >
              {t('footer.privacy')}
            </a>
          </span>
        </div>
      </footer>
    </div>
  )
}
