import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Header } from './components/Header'
import { HelpPanel } from './features/help/HelpPanel'
import { ResultsPanel } from './features/results/ResultsPanel'
import { SearchPanel } from './features/search/SearchPanel'
import { SettingsPanel } from './features/settings/SettingsPanel'
import { TargetsPanel } from './features/targets/TargetsPanel'
import { disposeSolverWorker } from './solver/client'
import { usePlannerStore } from './store/planner'
import styles from './App.module.css'

export default function App() {
  const { t } = useTranslation()
  const [helpOpen, setHelpOpen] = useState(false)
  const closeHelp = useCallback(() => setHelpOpen(false), [])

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
      <Header patch={patch} helpOpen={helpOpen} onOpenHelp={() => setHelpOpen(true)} />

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
            <a className={styles.footerLink} href="/privacy">
              {t('footer.privacy')}
            </a>
          </span>
        </div>
      </footer>

      {helpOpen ? <HelpPanel onClose={closeHelp} /> : null}
    </div>
  )
}
