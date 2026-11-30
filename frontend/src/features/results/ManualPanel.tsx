import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { PlanModelResponse, Quality } from '../../api/types'
import { ItemIcon } from '../../components/ItemIcon'
import { QualityBadge } from '../../components/QualityBadge'
import { useItemIcons } from '../../hooks/useItemIcons'
import { formatGil } from '../../lib/format'
import {
  buildManualTree,
  estimateBuyForPlan,
  estimateCraftCost,
  storeComparison,
  type ManualBuyContext,
  type ManualComparison,
  type ManualComparisonState,
  type ManualMode,
  type ManualNode,
} from '../../lib/manual'
import { usePlannerStore } from '../../store/planner'
import styles from './ManualPanel.module.css'

interface ModeToggleProps {
  mode: ManualMode
  craftable: boolean
  label: string
  onChange: (mode: ManualMode) => void
}

function ModeToggle({ mode, craftable, label, onChange }: ModeToggleProps) {
  const { t } = useTranslation()
  return (
    <span className={styles.toggle} role="group" aria-label={label}>
      <button
        type="button"
        className={`${styles.toggleButton} ${mode === 'CRAFT' ? styles.toggleActive : ''}`}
        aria-pressed={mode === 'CRAFT'}
        disabled={!craftable}
        onClick={() => onChange('CRAFT')}
      >
        {t('manual.craft')}
      </button>
      <button
        type="button"
        className={`${styles.toggleButton} ${mode === 'BUY' ? styles.toggleActive : ''}`}
        aria-pressed={mode === 'BUY'}
        onClick={() => onChange('BUY')}
      >
        {t('manual.buy')}
      </button>
    </span>
  )
}

interface NodeActionsProps {
  comparison?: ManualComparison
  busy: boolean
  disabled: boolean
  onCompare: () => void
}

function NodeActions({ comparison, busy, disabled, onCompare }: NodeActionsProps) {
  const { t, i18n } = useTranslation()
  const gil = (value: number | null) =>
    value === null ? t('common.dash') : formatGil(value, i18n.language, t('common.gil'))

  return (
    <div className={styles.actions}>
      <button
        type="button"
        className="btn"
        onClick={onCompare}
        disabled={disabled}
        aria-busy={busy}
      >
        {busy ? <span className="spinner" aria-hidden="true" /> : null}
        {t('manual.whatIf')}
      </button>
      {comparison ? (
        <span className={styles.exact} title={t('manual.exactHint')}>
          <span>
            {t('manual.exactBuy')}: <strong>{gil(comparison.buy)}</strong>
          </span>
          <span>
            {t('manual.exactCraft')}: <strong>{gil(comparison.craft)}</strong>
          </span>
          {comparison.error ? (
            <span className={styles.compareError}>{t('manual.compareFailed')}</span>
          ) : null}
        </span>
      ) : null}
    </div>
  )
}

interface CostLineProps {
  buy: number | null
  craft: number | null
  cheaper: 'BUY' | 'CRAFT' | null
  /** False for raw/gather-only nodes: only the buy cost is meaningful. */
  craftable: boolean
  /** Average price per unit of the quick buy estimate (tooltip detail). */
  buyUnit: number | null
  /** Worlds actually used by the quick buy estimate (tooltip detail). */
  buyWorlds: string[]
  /** True when part of the buy came from outside the selected plan's worlds. */
  buyOutsideWorlds: boolean
}

function CostLine({
  buy,
  craft,
  cheaper,
  craftable,
  buyUnit,
  buyWorlds,
  buyOutsideWorlds,
}: CostLineProps) {
  const { t, i18n } = useTranslation()
  const gil = (value: number | null) =>
    value === null ? t('common.dash') : formatGil(value, i18n.language, t('common.gil'))

  // Compact one-line value: the details live in the tooltip, not in the row.
  const buyTitle =
    buy !== null && buyUnit !== null
      ? t('manual.buyHint', {
          unit: formatGil(buyUnit, i18n.language, t('common.gil')),
          worlds: buyWorlds.length > 0 ? buyWorlds.join(', ') : t('common.dash'),
        })
      : undefined
  const outside = buy !== null && buyOutsideWorlds

  return (
    <div className={styles.costs}>
      <span className={cheaper === 'BUY' ? styles.cheaper : styles.cost}>
        {t('manual.buyCost')}:{' '}
        <span className={styles.buyValue} title={buyTitle}>
          {gil(buy)}
          {outside ? (
            <span className={styles.outsideMark} title={t('manual.outsideWorlds')}>
              <span aria-hidden="true">*</span>
              <span className="srOnly">{t('manual.outsideWorlds')}</span>
            </span>
          ) : null}
        </span>
        {cheaper === 'BUY' ? (
          <span className={styles.cheaperMark}>{t('manual.cheaper')}</span>
        ) : null}
      </span>
      {craftable ? (
        <span className={cheaper === 'CRAFT' ? styles.cheaper : styles.cost}>
          {t('manual.craftCost')}: {gil(craft)}
          {cheaper === 'CRAFT' ? (
            <span className={styles.cheaperMark}>{t('manual.cheaper')}</span>
          ) : null}
        </span>
      ) : null}
    </div>
  )
}

function quickCosts(
  model: PlanModelResponse,
  node: ManualNode,
  qualityOverrides: Record<number, Quality>,
  buyContext: ManualBuyContext,
): CostLineProps {
  const estimate = estimateBuyForPlan(
    model,
    node.itemId,
    node.hq,
    node.requiredQuantity,
    buyContext,
  )
  const buy = estimate.total
  const craft = node.craftable
    ? estimateCraftCost(
        model,
        node.itemId,
        node.hq,
        node.requiredQuantity,
        qualityOverrides,
        buyContext,
      )
    : null
  const cheaper =
    buy !== null && craft !== null && buy !== craft
      ? buy < craft
        ? 'BUY'
        : 'CRAFT'
      : null
  return {
    buy,
    craft,
    cheaper,
    craftable: node.craftable,
    buyUnit: estimate.unit,
    buyWorlds: estimate.worlds,
    buyOutsideWorlds: estimate.outsideWorlds,
  }
}

function nodeKey(node: ManualNode): string {
  return `${node.itemId}:${node.hq ? 'HQ' : 'NQ'}`
}

export function ManualPanel() {
  const { t } = useTranslation()
  const craftStrategy = usePlannerStore((store) => store.craftStrategy)
  const model = usePlannerStore((store) => store.model)
  const pricingModel = usePlannerStore((store) => store.pricingModel)
  const plans = usePlannerStore((store) => store.plans)
  const selectedPlan = usePlannerStore((store) => store.selectedPlan)
  const targets = usePlannerStore((store) => store.targets)
  const includeVendors = usePlannerStore((store) => store.includeVendors)
  const qualityOverrides = usePlannerStore((store) => store.qualityOverrides)
  const manualChoices = usePlannerStore((store) => store.manualChoices)
  const setLock = usePlannerStore((store) => store.setLock)
  const setManualChoice = usePlannerStore((store) => store.setManualChoice)
  const clearManualChoices = usePlannerStore((store) => store.clearManualChoices)
  const compareManual = usePlannerStore((store) => store.compareManual)
  const manualComparing = usePlannerStore((store) => store.manualComparing)
  const status = usePlannerStore((store) => store.status)
  const isRefreshing = usePlannerStore((store) => store.isRefreshing)
  const solverProgress = usePlannerStore((store) => store.solverProgress)

  // What-if compares run through waitForIdleSolver, which would cancel an
  // active main plan solve; block them until the solve is idle.
  const calculating = status === 'loading' || isRefreshing || solverProgress !== null

  // Icons the solver already knows: avoids one refetch per item per row.
  const knownIcons = useMemo(() => {
    const map = new Map<number, string>()
    for (const source of [model, pricingModel]) {
      for (const item of source?.items ?? []) {
        if (item.iconUrl) {
          map.set(item.itemId, item.iconUrl)
        }
      }
    }
    return map
  }, [model, pricingModel])

  const [comparisonState, setComparisonState] = useState<ManualComparisonState>({
    signature: null,
    map: {},
  })
  const [pendingKey, setPendingKey] = useState<string | null>(null)

  const plan = plans[selectedPlan] ?? plans[0]
  // Quick estimates use the unlocked pricing model so a CRAFT lock cannot hide
  // the node's buy price. Fall back to the main model if pricing failed.
  const pricingSource = pricingModel ?? model
  const tree = useMemo(
    () =>
      pricingSource && plan
        ? buildManualTree(pricingSource, plan, targets, qualityOverrides, manualChoices)
        : [],
    [pricingSource, plan, targets, qualityOverrides, manualChoices],
  )

  // Quick estimates follow the selected Pareto plan: its worlds plus home.
  const homeWorldName = pricingSource
    ? (pricingSource.worlds.find((world) => world.id === pricingSource.homeWorldId)?.name ??
      null)
    : null
  const buyContext = useMemo<ManualBuyContext | undefined>(
    () => (plan ? { plan, homeWorldName, includeVendors } : undefined),
    [plan, homeWorldName, includeVendors],
  )

  // Signature deliberately excludes manualChoices: changing a toggle keeps the
  // exact comparison, while a new target/plan/quality/node set invalidates it.
  const comparisonSignature = useMemo(
    () =>
      JSON.stringify({
        model: pricingSource?.pricesAsOf ?? null,
        targets: targets.map((target) => [
          target.itemId,
          target.quantity,
          target.quality,
          target.lock,
        ]),
        quality: Object.entries(qualityOverrides).sort(
          ([left], [right]) => Number(left) - Number(right),
        ),
        plan: plan
          ? [
              plan.moves,
              plan.totalCost,
              plan.crafts.map((craft) => [
                craft.itemId,
                craft.hq,
                craft.runs,
                craft.recipeId,
              ]),
              plan.purchases.map((purchase) => [
                purchase.itemId,
                purchase.hq,
                purchase.quantity,
              ]),
              plan.leftovers.map((leftover) => [
                leftover.itemId,
                leftover.hq,
                leftover.quantity,
              ]),
            ]
          : null,
        nodes: tree.map((node) => [
          node.itemId,
          node.hq,
          node.requiredQuantity,
          node.children.map((child) => [
            child.itemId,
            child.hq,
            child.requiredQuantity,
          ]),
        ]),
      }),
    [pricingSource, plan, targets, qualityOverrides, tree],
  )

  const costs = useMemo(() => {
    const map = new Map<ManualNode, CostLineProps>()
    if (!pricingSource || !buyContext) {
      return map
    }
    for (const node of tree) {
      map.set(node, quickCosts(pricingSource, node, qualityOverrides, buyContext))
      for (const child of node.children) {
        map.set(child, quickCosts(pricingSource, child, qualityOverrides, buyContext))
      }
    }
    return map
  }, [pricingSource, buyContext, tree, qualityOverrides])

  const icons = useItemIcons(
    tree.flatMap((node) => [node.itemId, ...node.children.map((child) => child.itemId)]),
    knownIcons,
  )

  if (craftStrategy !== 'MANUAL' || !pricingSource || !plan) {
    return null
  }

  const comparisons =
    comparisonState.signature === null ||
    comparisonState.signature === comparisonSignature
      ? comparisonState.map
      : {}

  const runCompare = async (node: ManualNode) => {
    const key = nodeKey(node)
    if (pendingKey !== null || manualComparing || calculating) {
      return
    }
    const signature = comparisonSignature
    setPendingKey(key)
    try {
      const result = await compareManual(node.itemId, node.hq)
      // Always keep the fresh result for its own signature: a different
      // signature replaces the map, so old numbers never survive a switch.
      // Results for inputs that changed mid-solve stay hidden by the
      // render-time signature filter.
      setComparisonState((current) => storeComparison(current, signature, key, result))
    } finally {
      setPendingKey(null)
    }
  }

  const reset = () => {
    for (const node of tree) {
      setLock(node.itemId, 'AUTO')
    }
    clearManualChoices()
    setComparisonState({ signature: comparisonSignature, map: {} })
  }

  const costFor = (node: ManualNode): CostLineProps =>
    costs.get(node) ?? {
      buy: null,
      craft: null,
      cheaper: null,
      craftable: node.craftable,
      buyUnit: null,
      buyWorlds: [],
      buyOutsideWorlds: false,
    }

  // Non-craftable nodes are announced by the row badge instead; only the
  // HQ-specific warning needs a note of its own.
  const notice = (node: ManualNode) =>
    node.craftUnavailableBecauseHq ? (
      <p className={styles.note}>{t('manual.hqCraftUnavailable')}</p>
    ) : null

  const comparisonFor = (node: ManualNode) => comparisons[nodeKey(node)]
  const isBusy = (node: ManualNode) => pendingKey === nodeKey(node)

  return (
    <section className={`card ${styles.panel}`} aria-labelledby="manual-title">
      <div className={styles.head}>
        <div>
          <h2 id="manual-title" className={styles.title}>
            {t('manual.title')}
          </h2>
          <p className="hint">{t('manual.hint')}</p>
        </div>
        <button
          type="button"
          className={`btn ${styles.reset}`}
          onClick={reset}
          disabled={manualComparing || calculating}
        >
          {t('manual.reset')}
        </button>
      </div>

      <ul className={styles.list}>
        {tree.map((node) => {
          const icon = icons.get(node.itemId)
          const nodeCosts = costFor(node)
          return (
            <li key={nodeKey(node)} className={styles.target}>
              <div className={styles.row}>
                <span className={styles.itemCell}>
                  {icon ? <ItemIcon src={icon} size={32} /> : null}
                  <span className={styles.itemText}>
                    <span className={styles.itemName}>
                      {node.name}
                      <QualityBadge hq={node.hq} />
                    </span>
                    <span className={styles.quantity}>
                      {t('manual.quantity', { count: node.requiredQuantity })}
                    </span>
                  </span>
                </span>
                {node.craftable ? (
                  <ModeToggle
                    mode={node.mode}
                    craftable
                    label={node.name}
                    onChange={(mode) => setLock(node.itemId, mode)}
                  />
                ) : (
                  <span className={styles.gatherBadge}>{t('manual.onlyBuy')}</span>
                )}
              </div>

              {notice(node)}

              {node.craftable ? (
                <NodeActions
                  comparison={comparisonFor(node)}
                  busy={isBusy(node)}
                  disabled={manualComparing || pendingKey !== null || calculating}
                  onCompare={() => void runCompare(node)}
                />
              ) : null}

              <CostLine {...nodeCosts} />

              {node.children.length > 0 ? (
                <details className={styles.subcrafts}>
                  <summary className={styles.subcraftsSummary}>
                    {t('manual.ingredients', { count: node.children.length })}
                  </summary>
                  <ul className={styles.children}>
                    {node.children.map((child, index) => {
                      const childIcon = icons.get(child.itemId)
                      const childCosts = costFor(child)
                      return (
                        <li key={`${nodeKey(child)}-${index}`} className={styles.child}>
                          <div className={styles.row}>
                            <span className={styles.itemCell}>
                              {childIcon ? <ItemIcon src={childIcon} size={28} /> : null}
                              <span className={styles.itemText}>
                                <span className={styles.itemName}>
                                  {child.name}
                                  <QualityBadge hq={child.hq} />
                                </span>
                                <span className={styles.quantity}>
                                  {t('manual.quantity', { count: child.requiredQuantity })}
                                </span>
                              </span>
                            </span>
                            {child.craftable ? (
                              <ModeToggle
                                mode={child.mode}
                                craftable
                                label={child.name}
                                onChange={(mode) => setManualChoice(child.itemId, mode)}
                              />
                            ) : (
                              <span className={styles.gatherBadge}>{t('manual.gatherOnly')}</span>
                            )}
                          </div>

                          {notice(child)}

                          <CostLine {...childCosts} />

                          {child.craftable ? (
                            <NodeActions
                              comparison={comparisonFor(child)}
                              busy={isBusy(child)}
                              disabled={manualComparing || pendingKey !== null || calculating}
                              onCompare={() => void runCompare(child)}
                            />
                          ) : null}
                        </li>
                      )
                    })}
                  </ul>
                </details>
              ) : null}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
