import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { RefreshIcon } from '../../components/Icons'
import { getHomeWorldGroups } from '../../lib/worlds'
import { FALLBACK_TRAVEL } from '../../solver/limits'
import { usePlannerStore, FALLBACK_MAX_MOVES, type UiCraftStrategy } from '../../store/planner'
import styles from './SettingsPanel.module.css'

const STRATEGY_OPTIONS: ReadonlyArray<{
  value: UiCraftStrategy
  titleKey: string
  hintKey: string
}> = [
  {
    value: 'AUTO',
    titleKey: 'settings.strategyAuto',
    hintKey: 'settings.strategyAutoHint',
  },
  {
    value: 'TARGET_ONLY',
    titleKey: 'settings.strategyTargetOnly',
    hintKey: 'settings.strategyTargetOnlyHint',
  },
  {
    value: 'FULL_TREE',
    titleKey: 'settings.strategyFullTree',
    hintKey: 'settings.strategyFullTreeHint',
  },
  {
    value: 'MANUAL',
    titleKey: 'settings.strategyManual',
    hintKey: 'settings.strategyManualHint',
  },
]

export function SettingsPanel() {
  const { t } = useTranslation()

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
  const craftStrategy = usePlannerStore((store) => store.craftStrategy)
  const setCraftStrategy = usePlannerStore((store) => store.setCraftStrategy)

  const status = usePlannerStore((store) => store.status)
  const isRefreshing = usePlannerStore((store) => store.isRefreshing)
  const plansCount = usePlannerStore((store) => store.plans.length)
  const solverProgress = usePlannerStore((store) => store.solverProgress)
  const calculate = usePlannerStore((store) => store.calculate)
  const cancelSolve = usePlannerStore((store) => store.cancelSolve)

  const groups = getHomeWorldGroups(meta)
  const homePhysical = meta?.dataCenters
    .find((dc) => dc.worlds.some((world) => world.id === homeWorldId))
    ?.physicalDc?.toLowerCase()
  // ADR 0008: NA <-> EU travel is temporary; the plan can still include it.
  const hasTemporaryTravel = homePhysical
    ? Object.values(meta?.travel?.reachability[homePhysical] ?? {}).includes('temporary')
    : false
  const busy = status === 'loading' || isRefreshing || solverProgress !== null
  const disabled = targets.length === 0 || busy

  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (!busy) return
    const timer = window.setTimeout(() => setSlow(true), 30_000)
    return () => {
      window.clearTimeout(timer)
      setSlow(false)
    }
  }, [busy])
  const maxMovesLimit = meta?.limits?.maxMoves ?? FALLBACK_MAX_MOVES
  const travel = meta?.travel ?? FALLBACK_TRAVEL
  const travelWorldCost = travel.costs.world
  const travelCrossDcCost = Math.max(
    0,
    ...Object.values(travel.costs.base).flatMap((destinations) =>
      Object.values(destinations).filter((cost): cost is number => cost !== null),
    ),
  )
  const selectedStrategy =
    STRATEGY_OPTIONS.find((option) => option.value === craftStrategy) ?? STRATEGY_OPTIONS[0]

  const progressLabel = solverProgress
    ? solverProgress.phase === 'loading'
      ? t('settings.loadingSolver')
      : t('settings.solverProgress', {
          done: solverProgress.k ?? 0,
          total: solverProgress.total ?? 0,
        })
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

          {hasTemporaryTravel ? (
            <p className="hint">{t('settings.temporaryTravel')}</p>
          ) : null}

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
              max={maxMovesLimit}
              step={1}
              value={maxMoves}
              onChange={(event) => setMaxMoves(Number(event.target.value))}
              aria-label={t('settings.maxMoves')}
            />
            <p className="hint">
              {t('settings.maxMovesHint', {
                world: travelWorldCost,
                cross: travelCrossDcCost,
              })}
            </p>
          </div>

          <label className={styles.check} title={t('settings.vendorsHint')}>
            <input
              type="checkbox"
              checked={includeVendors}
              onChange={(event) => setIncludeVendors(event.target.checked)}
            />
            <span className={styles.checkText}>
              <span className={styles.checkLabel}>{t('settings.vendors')}</span>
            </span>
          </label>

          <div
            className="field"
            role="radiogroup"
            aria-label={t('settings.craftStrategy')}
          >
            <span className="label">{t('settings.craftStrategy')}</span>
            <div className={styles.strategySegment}>
              {STRATEGY_OPTIONS.map((option) => (
                <label
                  key={option.value}
                  className={`${styles.strategyOption}${
                    craftStrategy === option.value ? ` ${styles.strategyOptionActive}` : ''
                  }`}
                  title={t(option.hintKey)}
                >
                  <input
                    type="radio"
                    name="craft-strategy"
                    className={styles.strategyInput}
                    value={option.value}
                    checked={craftStrategy === option.value}
                    onChange={() => setCraftStrategy(option.value)}
                  />
                  <span className={styles.strategyTitle}>{t(option.titleKey)}</span>
                </label>
              ))}
            </div>
            <p className={styles.strategyDesc}>{t(selectedStrategy.hintKey)}</p>
          </div>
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

          {busy ? (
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
            <RefreshIcon size={16} />
            {t('settings.refresh')}
          </button>
        </div>

        {busy && slow ? (
          <p className={styles.slowNotice} role="status" aria-live="polite">
            {t('settings.slowSolve')}
          </p>
        ) : null}

      </div>
    </section>
  )
}