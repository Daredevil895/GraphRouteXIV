import { useTranslation } from 'react-i18next'

import { AlertIcon } from '../../components/Icons'
import { PriceFreshness } from '../../components/PriceFreshness'
import { useNow } from '../../hooks/useNow'
import { describeError } from '../../lib/errorMessage'
import { formatDateTime, formatDateTimeSeconds } from '../../lib/format'
import { getHomeWorlds } from '../../lib/worlds'
import { FALLBACK_MAX_RUNS_PER_RECIPE } from '../../solver/limits'
import { usePlannerStore, FALLBACK_MAX_MOVES, type AppError } from '../../store/planner'
import { HqMaterialsPanel } from './HqMaterialsPanel'
import { ManualPanel } from './ManualPanel'
import { ParetoList } from './ParetoList'
import { PlanDetails } from './PlanDetails'
import { UnavailableDialog } from './UnavailableDialog'
import styles from './ResultsPanel.module.css'

interface ErrorNoticeProps {
  error: AppError
  maxMovesLimit: number
  maxRunsPerRecipe: number
  onRetry: () => void
  onRaiseLimit: (moves: number) => void
  manualFixedHint?: string | null
  onClearFixed?: () => void
}

function ErrorNotice({
  error,
  maxMovesLimit,
  maxRunsPerRecipe,
  onRetry,
  onRaiseLimit,
  manualFixedHint,
  onClearFixed,
}: ErrorNoticeProps) {
  const { t } = useTranslation()
  const current = error.maxMoves ?? 0
  const nextLimit =
    error.kind === 'infeasible' ? Math.min(maxMovesLimit, current + 2) : null

  return (
    <div className={styles.error} role="alert">
      <AlertIcon size={19} className={styles.errorIcon} />
      <div className={styles.errorBody}>
        <div className={styles.errorTitle}>{t('errors.title')}</div>
        <p className={styles.errorText}>{describeError(error, t)}</p>
        {error.kind === 'infeasible' ? (
          <p className={styles.errorHint}>
            {t('errors.infeasibleRunsHint', { runs: maxRunsPerRecipe })}
          </p>
        ) : null}
        {manualFixedHint ? <p className={styles.errorHint}>{manualFixedHint}</p> : null}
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
          {onClearFixed ? (
            <button type="button" className="btn btnPrimary" onClick={onClearFixed}>
              {t('errors.clearFixedAndRetry')}
            </button>
          ) : null}
          <button type="button" className="btn" onClick={onRetry}>
            {t('errors.retry')}
          </button>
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
  const restored = usePlannerStore((store) => store.restored)
  const error = usePlannerStore((store) => store.error)
  const plans = usePlannerStore((store) => store.plans)
  const selectedPlan = usePlannerStore((store) => store.selectedPlan)
  const warnings = usePlannerStore((store) => store.warnings)
  const pricesAsOf = usePlannerStore((store) => store.pricesAsOf)
  const marketDataAsOf = usePlannerStore((store) => store.marketDataAsOf)
  const computedAt = usePlannerStore((store) => store.computedAt)
  const stale = usePlannerStore((store) => store.stale)
  const selectPlan = usePlannerStore((store) => store.selectPlan)
  const calculate = usePlannerStore((store) => store.calculate)
  const setMaxMoves = usePlannerStore((store) => store.setMaxMoves)
  const meta = usePlannerStore((store) => store.meta)
  const homeWorldId = usePlannerStore((store) => store.homeWorldId)
  const targets = usePlannerStore((store) => store.targets)
  const resultStrategy = usePlannerStore((store) => store.resultStrategy)
  const solverTruncated = usePlannerStore((store) => store.solverTruncated)
  const craftStrategy = usePlannerStore((store) => store.craftStrategy)
  const model = usePlannerStore((store) => store.model)
  const pricingModel = usePlannerStore((store) => store.pricingModel)
  const qualityOverrides = usePlannerStore((store) => store.qualityOverrides)
  const manualChoices = usePlannerStore((store) => store.manualChoices)
  const setLock = usePlannerStore((store) => store.setLock)
  const clearManualChoices = usePlannerStore((store) => store.clearManualChoices)
  const materialOptions = usePlannerStore((store) => store.materialOptions)
  const setTargetQuality = usePlannerStore((store) => store.setTargetQuality)
  const setQualityOverride = usePlannerStore((store) => store.setQualityOverride)
  const itemsUnavailable = usePlannerStore((store) => store.itemsUnavailable)
  const dismissItemsUnavailable = usePlannerStore((store) => store.dismissItemsUnavailable)

  const plan = plans[selectedPlan] ?? plans[0]
  const homeWorldName =
    getHomeWorlds(meta).find((world) => world.id === homeWorldId)?.name ?? null
  const computedAtIso = computedAt ? new Date(computedAt).toISOString() : null
  const maxMovesLimit = meta?.limits?.maxMoves ?? FALLBACK_MAX_MOVES
  const maxRunsPerRecipe =
    meta?.limits?.maxRunsPerRecipe ?? FALLBACK_MAX_RUNS_PER_RECIPE
  const allWarnings = warnings
    .filter(
      (warning) =>
        !(warning.includes('HQ crafting chance') && (plan?.crafts.length ?? 0) === 0),
    )
    .map((warning) => (warning.includes('HQ crafting chance') ? t('results.hqWarning') : warning))

  const canCraftFallback =
    itemsUnavailable?.canCraftFallback === true && craftStrategy === 'TARGET_ONLY'
  const craftFallback = () => {
    if (canCraftFallback) {
      void calculate({ allowCraftFallback: true })
    }
  }

  const manualFixed =
    craftStrategy === 'MANUAL' &&
    (targets.some((target) => target.lock !== 'AUTO') ||
      Object.values(manualChoices).some((mode) => mode !== 'AUTO'))
  const clearManualFixed = () => {
    for (const target of targets) {
      setLock(target.itemId, 'AUTO')
    }
    clearManualChoices()
    void calculate()
  }
  const manualFixedHint =
    error?.kind === 'infeasible' && manualFixed ? t('errors.infeasibleLocksHint') : null

  const noHqItems = itemsUnavailable?.items.filter((item) => item.reason === 'NO_HQ_LISTINGS') ?? []
  const useNq = () => {
    if (noHqItems.length === 0) {
      return
    }
    for (const item of noHqItems) {
      if (targets.some((target) => target.itemId === item.itemId)) {
        setTargetQuality(item.itemId, 'NQ')
      }
      if (qualityOverrides[item.itemId] === 'HQ') {
        setQualityOverride(item.itemId, false)
      }
    }
    void calculate()
  }

  if (status === 'idle' || (status === 'success' && plans.length === 0)) {
    return (
      <>
        {craftStrategy === 'MANUAL' ? <ManualPanel /> : null}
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
      </>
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
    if (error.kind === 'itemsUnavailable' && itemsUnavailable) {
      return (
        <UnavailableDialog
          state={{ ...itemsUnavailable, canCraftFallback }}
          onCraft={craftFallback}
          onClose={dismissItemsUnavailable}
          onUseNq={noHqItems.length > 0 ? useNq : undefined}
        />
      )
    }
    return (
      <section className="card">
        <div className="cardBody">
          <ErrorNotice
            error={error}
            maxMovesLimit={maxMovesLimit}
            maxRunsPerRecipe={maxRunsPerRecipe}
            onRetry={() => void calculate()}
            onRaiseLimit={(moves) => {
              setMaxMoves(moves)
              void calculate()
            }}
            manualFixedHint={manualFixedHint}
            onClearFixed={manualFixedHint ? clearManualFixed : undefined}
          />
        </div>
      </section>
    )
  }

  if (!plan) {
    return null
  }

  return (
    <section aria-labelledby="results-title">
      <header className={styles.head}>
        <h2 id="results-title" className={styles.headTitle}>
          {t('results.title')}
        </h2>
        <div className={styles.headMeta}>
          {resultStrategy ? (
            <span className="badge">{t(`strategy.${resultStrategy}`)}</span>
          ) : null}
          {solverTruncated ? (
            <span className="badge" title={t('results.approximateHint')}>
              {t('results.approximate')}
            </span>
          ) : null}
          {isRefreshing ? (
            <span className={styles.busy}>
              <span className="spinner" aria-hidden="true" />
              {t('settings.calculating')}
            </span>
          ) : null}
          <span className={styles.metaLine}>
            <PriceFreshness
              pricesAsOf={pricesAsOf}
              marketDataAsOf={marketDataAsOf}
              now={now}
            />
            {computedAtIso ? (
              <span className={styles.pricesLine}>
                {t('results.computedAt', {
                  time: formatDateTimeSeconds(computedAtIso, i18n.language),
                })}
              </span>
            ) : null}
          </span>
        </div>
      </header>

      {restored ? (
        <p className={styles.stale} role="status">
          {t('results.restored')}
        </p>
      ) : null}

      {stale && pricesAsOf && computedAtIso ? (
        <p className={styles.stale} role="status">
          {t('results.stalePrices', {
            pricesTime: formatDateTime(pricesAsOf, i18n.language),
            computedAt: formatDateTimeSeconds(computedAtIso, i18n.language),
          })}
        </p>
      ) : null}

      {error && error.kind !== 'itemsUnavailable' ? (
        <ErrorNotice
          error={error}
          maxMovesLimit={maxMovesLimit}
          maxRunsPerRecipe={maxRunsPerRecipe}
          onRetry={() => void calculate()}
          onRaiseLimit={(moves) => {
            setMaxMoves(moves)
            void calculate()
          }}
          manualFixedHint={manualFixedHint}
          onClearFixed={manualFixedHint ? clearManualFixed : undefined}
        />
      ) : null}

      {dirty && !(craftStrategy === 'MANUAL' && (pricingModel ?? model)) ? (
        <p className={styles.dirty}>{t('settings.dirty')}</p>
      ) : null}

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

      {/* HQ-materials strip: wide tile row above the Pareto/plan grid. */}
      {materialOptions.length > 0 ? <HqMaterialsPanel /> : null}

      {craftStrategy === 'MANUAL' ? <ManualPanel /> : null}

      <div className={styles.grid}>
        <ParetoList plans={plans} selected={selectedPlan} onSelect={selectPlan} />
        <PlanDetails
          plan={plan}
          index={selectedPlan}
          pricesAsOf={pricesAsOf ?? ''}
          homeWorldName={homeWorldName}
          targets={targets}
        />
      </div>

      {itemsUnavailable ? (
        <UnavailableDialog
          state={{ ...itemsUnavailable, canCraftFallback }}
          onCraft={craftFallback}
          onClose={dismissItemsUnavailable}
          onUseNq={noHqItems.length > 0 ? useNq : undefined}
        />
      ) : null}
    </section>
  )
}
