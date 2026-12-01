import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { ItemIcon } from '../../components/ItemIcon'
import { QualityBadge } from '../../components/QualityBadge'
import { useItemIcons } from '../../hooks/useItemIcons'
import { formatGil } from '../../lib/format'
import {
  priceBuy,
  priceCraft,
  type SkuBuyPrice,
  type SkuCraftPrice,
} from '../../lib/lots'
import {
  buildManualTree,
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

interface NodePrices {
  buy: SkuBuyPrice
  craft: SkuCraftPrice | null
}

interface PriceDetailsProps extends NodePrices {
  craftable: boolean
}

/** Collapsible per-node breakdown of the selected lots for both strategies. */
function PriceDetails({ buy, craft, craftable }: PriceDetailsProps) {
  const { t, i18n } = useTranslation()
  const gil = (value: number) => formatGil(value, i18n.language, t('common.gil'))

  const groups = [
    { key: 'optimal', label: t('manual.minTotal'), buy: buy.optimal, craft: craft?.optimal ?? null },
    { key: 'unit', label: t('manual.unitTotal'), buy: buy.unit, craft: craft?.unit ?? null },
  ]

  return (
    <details className={styles.details}>
      <summary className={styles.detailsSummary}>{t('manual.details')}</summary>
      <div className={styles.groups}>
        {groups.map((group) => (
          <div key={group.key} className={styles.group}>
            <div className={styles.groupTitle}>{group.label}</div>
            {group.buy ? (
              <ul className={styles.lots}>
                {group.buy.lots.map((lot, index) => (
                  <li key={index} className={styles.lot}>
                    <span className={styles.lotWorld}>
                      {lot.world}
                      {lot.vendor ? ` · ${t('manual.npc')}` : ''}
                    </span>
                    <span className={styles.lotQty}>×{lot.quantity}</span>
                    <span className={styles.lotUnit}>{gil(lot.unitPrice)}</span>
                    <span className={styles.lotTotal}>{gil(lot.total)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className={styles.noOffers}>{t('manual.noOffers')}</p>
            )}
            {craftable ? (
              <div className={styles.craftNumbers}>
                <span>
                  {t('manual.lotTotal')}: {group.craft ? gil(group.craft.total) : t('common.dash')}
                </span>
                <span>
                  {t('manual.ingredientCost')}:{' '}
                  {group.craft ? gil(group.craft.costBasis) : t('common.dash')}
                </span>
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </details>
  )
}

interface CostSummaryProps extends NodePrices {
  craftable: boolean
}

/** Two buy totals and, when craftable, two craft totals — always visible. */
function CostSummary({ buy, craft, craftable }: CostSummaryProps) {
  const { t, i18n } = useTranslation()
  const gil = (value: number | null | undefined) =>
    value === null || value === undefined
      ? t('common.dash')
      : formatGil(value, i18n.language, t('common.gil'))

  return (
    <div className={styles.costs}>
      <span className={styles.costGroup}>
        {t('manual.buyCost')}
        <span className={styles.variant}>
          {t('manual.minTotal')} <strong>{gil(buy.optimal?.total)}</strong>
        </span>
        <span className={styles.variant}>
          {t('manual.unitTotal')} <strong>{gil(buy.unit?.total)}</strong>
        </span>
      </span>
      {craftable ? (
        <span className={styles.costGroup}>
          {t('manual.craftCost')}
          <span className={styles.variant}>
            {t('manual.minTotal')} <strong>{gil(craft?.optimal?.total)}</strong>
          </span>
          <span className={styles.variant}>
            {t('manual.unitTotal')} <strong>{gil(craft?.unit?.total)}</strong>
          </span>
        </span>
      ) : null}
    </div>
  )
}

function nodeKey(node: ManualNode): string {
  return `${node.itemId}:${node.hq ? 'HQ' : 'NQ'}`
}

export function ManualPanel() {
  const { t } = useTranslation()
  const craftStrategy = usePlannerStore((store) => store.craftStrategy)
  const meta = usePlannerStore((store) => store.meta)
  const homeWorldId = usePlannerStore((store) => store.homeWorldId)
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
  const status = usePlannerStore((store) => store.status)
  const isRefreshing = usePlannerStore((store) => store.isRefreshing)
  const solverProgress = usePlannerStore((store) => store.solverProgress)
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

  // Physical DCs reachable from the home world (ADR 0008); undefined on old servers.
  const allowedPhysicalDcs = useMemo(() => {
    const travel = meta?.travel
    if (!travel) {
      return undefined
    }
    const homeDc = meta?.dataCenters.find((dc) =>
      dc.worlds.some((world) => world.id === homeWorldId),
    )
    const homePhysical = homeDc?.physicalDc?.toLowerCase()
    const row = homePhysical ? travel.reachability[homePhysical] : undefined
    if (!row) {
      return undefined
    }
    return new Set(
      Object.entries(row)
        .filter(([, cell]) => cell !== 'blocked')
        .map(([physical]) => physical.toLowerCase()),
    )
  }, [meta, homeWorldId])

  // Reachable whole-lot prices for every node; craft buys its direct ingredients.
  const prices = useMemo(() => {
    const map = new Map<ManualNode, NodePrices>()
    if (!pricingSource) {
      return map
    }
    const craftOptions = { includeVendors, qualityOverrides, plan, allowedPhysicalDcs }
    const add = (node: ManualNode) => {
      const buy = priceBuy(pricingSource, node.itemId, node.hq, node.requiredQuantity, {
        includeVendors,
        allowedPhysicalDcs,
      })
      const craft = node.craftable
        ? priceCraft(
            pricingSource,
            node.itemId,
            node.hq,
            node.requiredQuantity,
            craftOptions,
          )
        : null
      map.set(node, { buy, craft })
    }
    for (const node of tree) {
      add(node)
      for (const child of node.children) {
        add(child)
      }
    }
    return map
  }, [pricingSource, tree, includeVendors, qualityOverrides, plan, allowedPhysicalDcs])

  const icons = useItemIcons(
    tree.flatMap((node) => [node.itemId, ...node.children.map((child) => child.itemId)]),
    knownIcons,
  )

  if (craftStrategy !== 'MANUAL' || !pricingSource || !plan) {
    return null
  }

  const reset = () => {
    for (const node of tree) {
      setLock(node.itemId, 'AUTO')
    }
    clearManualChoices()
  }

  const fallbackPrices = (node: ManualNode): NodePrices => ({
    buy: { needed: node.requiredQuantity, optimal: null, unit: null },
    craft: null,
  })

  // Non-craftable nodes are announced by the row badge instead; only the
  // HQ-specific warning needs a note of its own.
  const notice = (node: ManualNode) =>
    node.craftUnavailableBecauseHq ? (
      <p className={styles.note}>{t('manual.hqCraftUnavailable')}</p>
    ) : null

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
          disabled={calculating}
        >
          {t('manual.reset')}
        </button>
      </div>

      <ul className={styles.list}>
        {tree.map((node) => {
          const icon = icons.get(node.itemId)
          const nodePrices = prices.get(node) ?? fallbackPrices(node)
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

              <CostSummary
                buy={nodePrices.buy}
                craft={nodePrices.craft}
                craftable={node.craftable}
              />
              <PriceDetails
                buy={nodePrices.buy}
                craft={nodePrices.craft}
                craftable={node.craftable}
              />

              {node.children.length > 0 ? (
                <details className={styles.subcrafts}>
                  <summary className={styles.subcraftsSummary}>
                    {t('manual.ingredients', { count: node.children.length })}
                  </summary>
                  <ul className={styles.children}>
                    {node.children.map((child, index) => {
                      const childIcon = icons.get(child.itemId)
                      const childPrices = prices.get(child) ?? fallbackPrices(child)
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

                          <CostSummary
                            buy={childPrices.buy}
                            craft={childPrices.craft}
                            craftable={child.craftable}
                          />
                          <PriceDetails
                            buy={childPrices.buy}
                            craft={childPrices.craft}
                            craftable={child.craftable}
                          />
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
