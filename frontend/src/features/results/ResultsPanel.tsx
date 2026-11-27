import { useTranslation } from 'react-i18next'

import { AlertIcon } from '../../components/Icons'
import { useNow } from '../../hooks/useNow'
import { describeError } from '../../lib/errorMessage'
import { formatDateTime, formatDateTimeSeconds, formatTime, minutesSince } from '../../lib/format'
import { getHomeWorlds } from '../../lib/worlds'
import { usePlannerStore, type AppError } from '../../store/planner'
import { ParetoList } from './ParetoList'
import { PlanDetails } from './PlanDetails'
import styles from './ResultsPanel.module.css'

interface ErrorNoticeProps {
  error: AppError
  onRetry: () => void
  onRaiseLimit: (moves: number) => void
  onServer?: () => void
}

function ErrorNotice({ error, onRetry, onRaiseLimit, onServer }: ErrorNoticeProps) {
  const { t } = useTranslation()
  const current = error.maxMoves ?? 0
  const nextLimit = error.kind === 'infeasible' ? Math.min(20, current + 2) : null

  return (
    <div className={styles.error} role="alert">
      <AlertIcon size={18} className={styles.errorIcon} />
      <div className={styles.errorBody}>
        <div className={styles.errorTitle}>{t('errors.title')}</div>
        <p className={styles.errorText}>{describeError(error, t)}</p>
        {error.detail ? (
          <details className={styles.details}>
            <summary>{t('errors.detail')}</summary>
            <pre>{error.detail}</pre>
          </details>
        ) : null}
        <div className={styles.errorActions}>
          {nextLimit !== null && nextLimit > current ? (
            <button
              type="button"
              className="btn btnPrimary"
              onClick={() => onRaiseLimit(nextLimit)}
            >
              {t('errors.infeasibleAction', { moves: nextLimit })}
            </button>
          ) : null}
          <button type="button" className="btn" onClick={onRetry}>
            {t('errors.retry')}
          </button>
          {onServer && error.kind === 'solver' ? (
            <button type="button" className="btn" onClick={onServer}>
              {t('settings.serverFallback')}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  )
}

export function ResultsPanel() {
  const { t, i18n } = useTranslation()
  const now = useNow(30_000)

  const status = usePlannerStore((store) => store.status)
  const isRefreshing = usePlannerStore((store) => store.isRefreshing)
  const dirty = usePlannerStore((store) => store.dirty)
  const error = usePlannerStore((store) => store.error)
  const plans = usePlannerStore((store) => store.plans)
  const selectedPlan = usePlannerStore((store) => store.selectedPlan)
  const warnings = usePlannerStore((store) => store.warnings)
  const pricesAsOf = usePlannerStore((store) => store.pricesAsOf)
  const computedAt = usePlannerStore((store) => store.computedAt)
  const stale = usePlannerStore((store) => store.stale)
  const solverMode = usePlannerStore((store) => store.solverMode)
  const solverTruncated = usePlannerStore((store) => store.solverTruncated)
  const selectPlan = usePlannerStore((store) => store.selectPlan)
  const calculate = usePlannerStore((store) => store.calculate)
  const setMaxMoves = usePlannerStore((store) => store.setMaxMoves)
  const meta = usePlannerStore((store) => store.meta)
  const homeWorldId = usePlannerStore((store) => store.homeWorldId)

  const plan = plans[selectedPlan] ?? plans[0]
  const homeWorldName =
    getHomeWorlds(meta).find((world) => world.id === homeWorldId)?.name ?? null
  const computedAtIso = computedAt ? new Date(computedAt).toISOString() : null
  const allWarnings = solverTruncated ? [t('results.partialSolve'), ...warnings] : warnings

  if (status === 'idle' || (status === 'success' && plans.length === 0)) {
    return (
      <section className="card" aria-labelledby="results-empty-title">
        <div className="cardHeader">
          <h2 id="results-empty-title" className="cardTitle">
            {t('results.title')}
          </h2>
        </div>
        <div className={styles.empty}>
          <p className={styles.emptyTitle}>{t('results.empty')}</p>
          <p className="hint">{t('results.emptyHint')}</p>
        </div>
      </section>
    )
  }

  if (status === 'loading') {
    return (
      <section className="card" aria-labelledby="results-loading-title">
        <div className="cardHeader">
          <h2 id="results-loading-title" className="cardTitle">
            {t('results.title')}
          </h2>
          <span className={styles.busy}>
            <span className="spinner" aria-hidden="true" />
            {t('results.loading')}
          </span>
        </div>
        <div className={styles.skeletonBody} aria-busy="true" aria-live="polite">
          <div className={`${styles.skeleton} ${styles.skeletonWide}`} />
          <div className={styles.skeleton} />
          <div className={`${styles.skeleton} ${styles.skeletonShort}`} />
          <div className={`${styles.skeleton} ${styles.skeletonWide}`} />
        </div>
      </section>
    )
  }

  if (status === 'error' && error) {
    return (
      <section className="card">
        <div className="cardBody">
          <ErrorNotice
            error={error}
            onRetry={() => void calculate()}
            onRaiseLimit={(moves) => {
              setMaxMoves(moves)
              void calculate()
            }}
            onServer={() => void calculate({ server: true })}
          />
        </div>
      </section>
    )
  }

  if (!plan) {
    return null
  }

  const minutes = pricesAsOf ? minutesSince(pricesAsOf, now) : 0
  const pricesLine = pricesAsOf
    ? `${t('prices.asOf', {
        time: formatTime(pricesAsOf, i18n.language),
      })} · ${minutes < 1 ? t('prices.justNow') : t('prices.minutesAgo', { count: minutes })}`
    : null

  return (
    <section aria-labelledby="results-title">
      <header className={styles.head}>
        <div>
          <h2 id="results-title" className={styles.headTitle}>
            {t('results.title')}
          </h2>
          <p className="hint">{t('results.subtitle')}</p>
        </div>
        <div className={styles.headMeta}>
          {solverMode === 'server' ? (
            <span className="badge">{t('results.serverMode')}</span>
          ) : null}
          {isRefreshing ? (
            <span className={styles.busy}>
              <span className="spinner" aria-hidden="true" />
              {t('settings.calculating')}
            </span>
          ) : null}
          {computedAtIso ? (
            <span className={styles.pricesLine}>
              {t('results.computedAt', {
                time: formatDateTimeSeconds(computedAtIso, i18n.language),
              })}
            </span>
          ) : null}
          {pricesLine ? <span className={styles.pricesLine}>{pricesLine}</span> : null}
        </div>
      </header>

      {stale && pricesAsOf && computedAtIso ? (
        <p className={styles.stale} role="status">
          {t('results.stalePrices', {
            pricesTime: formatDateTime(pricesAsOf, i18n.language),
            computedAt: formatDateTimeSeconds(computedAtIso, i18n.language),
          })}
        </p>
      ) : null}

      {error ? (
        <ErrorNotice
          error={error}
          onRetry={() => void calculate()}
          onRaiseLimit={(moves) => {
            setMaxMoves(moves)
            void calculate()
          }}
          onServer={() => void calculate({ server: true })}
        />
      ) : null}

      {dirty ? <p className={styles.dirty}>{t('settings.dirty')}</p> : null}

      {allWarnings.length > 0 ? (
        <div className={styles.warnings}>
          <div className={styles.warningsTitle}>{t('results.warnings')}</div>
          <ul>
            {allWarnings.map((warning, position) => (
              <li key={`${warning}-${position}`}>{warning}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className={styles.grid}>
        <ParetoList plans={plans} selected={selectedPlan} onSelect={selectPlan} />
        <PlanDetails
          plan={plan}
          index={selectedPlan}
          pricesAsOf={pricesAsOf ?? ''}
          homeWorldName={homeWorldName}
        />
      </div>
    </section>
  )
}
