import { useTranslation } from 'react-i18next'

import { RefreshIcon } from '../../components/Icons'
import { useNow } from '../../hooks/useNow'
import { formatTime, minutesSince } from '../../lib/format'
import { getHomeWorldGroups } from '../../lib/worlds'
import { usePlannerStore } from '../../store/planner'
import styles from './SettingsPanel.module.css'

export function SettingsPanel() {
  const { t, i18n } = useTranslation()
  const now = useNow(30_000)

  const meta = usePlannerStore((store) => store.meta)
  const metaLoading = usePlannerStore((store) => store.metaLoading)
  const metaError = usePlannerStore((store) => store.metaError)
  const loadMeta = usePlannerStore((store) => store.loadMeta)

  const targets = usePlannerStore((store) => store.targets)
  const homeWorldId = usePlannerStore((store) => store.homeWorldId)
  const setHomeWorld = usePlannerStore((store) => store.setHomeWorld)
  const maxMoves = usePlannerStore((store) => store.maxMoves)
  const setMaxMoves = usePlannerStore((store) => store.setMaxMoves)
  const includeVendors = usePlannerStore((store) => store.includeVendors)
  const setIncludeVendors = usePlannerStore((store) => store.setIncludeVendors)

  const status = usePlannerStore((store) => store.status)
  const isRefreshing = usePlannerStore((store) => store.isRefreshing)
  const plansCount = usePlannerStore((store) => store.plans.length)
  const pricesAsOf = usePlannerStore((store) => store.pricesAsOf)
  const dirty = usePlannerStore((store) => store.dirty)
  const solverProgress = usePlannerStore((store) => store.solverProgress)
  const calculate = usePlannerStore((store) => store.calculate)
  const cancelSolve = usePlannerStore((store) => store.cancelSolve)

  const groups = getHomeWorldGroups(meta)
  const busy = status === 'loading' || isRefreshing || solverProgress !== null
  const disabled = targets.length === 0 || busy

  const progressLabel = solverProgress
    ? solverProgress.phase === 'loading'
      ? t('settings.loadingSolver')
      : t('settings.solverProgress', {
          done: solverProgress.k ?? 0,
          total: solverProgress.total ?? 0,
        })
    : null

  const minutes = pricesAsOf ? minutesSince(pricesAsOf, now) : 0
  const pricesLine = pricesAsOf
    ? `${t('prices.asOf', {
        time: formatTime(pricesAsOf, i18n.language),
      })} · ${minutes < 1 ? t('prices.justNow') : t('prices.minutesAgo', { count: minutes })}`
    : null

  return (
    <section className="card" aria-labelledby="settings-title">
      <div className="cardHeader">
        <h2 id="settings-title" className="cardTitle">
          {t('settings.title')}
        </h2>
      </div>

      <div className="cardBody">
        <div className={styles.stack}>
          <label className="field">
            <span className="label">{t('settings.homeWorld')}</span>
            <select
              className="select"
              value={homeWorldId}
              onChange={(event) => setHomeWorld(Number(event.target.value))}
              disabled={metaLoading || groups.length === 0}
            >
              {groups.map((group) => (
                <optgroup key={group.dataCenter.id} label={group.dataCenter.name}>
                  {group.worlds.map((world) => (
                    <option key={world.id} value={world.id}>
                      {world.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>

          {metaError ? (
            <div className={styles.metaError}>
              <p className="hint">{t('errors.network')}</p>
              <button type="button" className="btn" onClick={() => void loadMeta()}>
                {t('errors.retry')}
              </button>
            </div>
          ) : null}

          <div className="field">
            <div className={styles.rangeHead}>
              <span className="label">{t('settings.maxMoves')}</span>
              <span className={`badge ${styles.rangeValue}`}>{maxMoves}</span>
            </div>
            <input
              type="range"
              className={styles.range}
              min={0}
              max={20}
              step={1}
              value={maxMoves}
              onChange={(event) => setMaxMoves(Number(event.target.value))}
              aria-label={t('settings.maxMoves')}
            />
          </div>

          <label className={styles.check}>
            <input
              type="checkbox"
              checked={includeVendors}
              onChange={(event) => setIncludeVendors(event.target.checked)}
            />
            <span className={styles.checkText}>
              <span className={styles.checkLabel}>{t('settings.vendors')}</span>
              <span className="hint">{t('settings.vendorsHint')}</span>
            </span>
          </label>

          {pricesLine ? (
            <div className={styles.prices}>
              <span className={styles.pricesLine}>{pricesLine}</span>
              <span className="hint">{t('prices.autoNote')}</span>
            </div>
          ) : null}
        </div>

        <div className={styles.actions}>
          <button
            type="button"
            className={`btn btnPrimary btnBlock ${styles.calculate}`}
            onClick={() => void calculate()}
            disabled={disabled}
          >
            {progressLabel ? (
              <>
                <span className="spinner" aria-hidden="true" />
                {progressLabel}
              </>
            ) : status === 'loading' || isRefreshing ? (
              <>
                <span className="spinner" aria-hidden="true" />
                {t('settings.calculating')}
              </>
            ) : plansCount > 0 ? (
              t('settings.recalculate')
            ) : (
              t('settings.calculate')
            )}
          </button>

          {solverProgress ? (
            <button type="button" className="btn btnBlock" onClick={cancelSolve}>
              {t('settings.cancel')}
            </button>
          ) : null}

          <button
            type="button"
            className="btn btnBlock"
            onClick={() => void calculate({ refresh: true })}
            disabled={disabled}
          >
            <RefreshIcon size={15} />
            {t('settings.refresh')}
          </button>

          <button
            type="button"
            className={`btn btnBlock ${styles.serverButton}`}
            onClick={() => void calculate({ server: true })}
            disabled={disabled}
          >
            {t('settings.serverFallback')}
          </button>
        </div>

        {dirty ? <p className={styles.dirty}>{t('settings.dirty')}</p> : null}
        <p className={`hint ${styles.takesTime}`}>{t('settings.takesTime')}</p>
      </div>
    </section>
  )
}
