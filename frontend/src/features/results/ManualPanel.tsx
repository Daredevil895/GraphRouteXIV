import { useId, useMemo } from 'react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { ItemIcon } from '../../components/ItemIcon'
import { QualityBadge } from '../../components/QualityBadge'
import { useItemIcons } from '../../hooks/useItemIcons'
import { formatGil } from '../../lib/format'
import {
  buildManualTree,
  findRecipe,
  type ManualChoiceMode,
  type ManualNode,
  type ManualVariant,
} from '../../lib/manual'
import {
  computeManualRowPrices,
  manualSkuKey,
  type ManualOptionPrice,
  type ManualRowPrice,
} from '../../lib/manualPricing'
import { usePlannerStore } from '../../store/planner'
import styles from './ManualPanel.module.css'

interface ManualRowProps {
  mode: ManualChoiceMode
  craftable: boolean
  label: string
  kind: 'target' | 'child'
  depth: number
  icon?: string
  iconSize: number
  hq: boolean
  name: string
  quantity: number
  price: ManualRowPrice | undefined
  variant: ManualVariant
  disabled?: boolean
  qualityEditable?: boolean
  onQualityChange?: (hq: boolean) => void
  onChange: (mode: ManualChoiceMode) => void
}

function QualityToggle({
  hq,
  name,
  onChange,
}: {
  hq: boolean
  name: string
  onChange: (hq: boolean) => void
}) {
  const { t } = useTranslation()
  const groupName = useId()
  return (
    <span
      className={styles.qualityToggle}
      role="radiogroup"
      aria-label={t('manual.qualityFor', { name })}
    >
      {([false, true] as const).map((value) => (
        <label
          key={String(value)}
          className={`${styles.qualityOption}${hq === value ? ` ${styles.qualityOptionActive}` : ''}`}
        >
          <input
            type="radio"
            className={styles.qualityInput}
            name={groupName}
            checked={hq === value}
            onChange={() => onChange(value)}
          />
          <span>{value ? t('common.hq') : t('common.nq')}</span>
        </label>
      ))}
    </span>
  )
}

function ManualRow({
  mode,
  craftable,
  label,
  kind,
  depth,
  icon,
  iconSize,
  hq,
  name,
  quantity,
  price,
  variant,
  disabled = false,
  qualityEditable = false,
  onQualityChange,
  onChange,
}: ManualRowProps) {
  const { t, i18n } = useTranslation()
  const sourceName = (source: string) => (source === 'NPC' ? t('manual.npc') : source)
  const shared = price !== undefined && price.poolQuantity > quantity
  const fixed = craftable && mode !== 'AUTO'

  const renderOption = (choice: 'BUY' | 'CRAFT') => {
    const option: ManualOptionPrice | undefined = price
      ? choice === 'CRAFT'
        ? price.craft[variant]
        : price.buy[variant]
      : undefined
    const active = mode === choice
    const priceText =
      option?.total == null
        ? t('common.dash')
        : formatGil(option.total, i18n.language, t('common.gil'))
    const sources = option ? option.sources.map(sourceName).join(', ') : ''
    const noOffers = option?.total == null && !sources

    return (
      <button
        type="button"
        className={`${styles.option} ${active ? styles.optionActive : ''}`}
        aria-pressed={active}
        disabled={disabled}
        onClick={() => onChange(choice)}
      >
        <span className={styles.optionHead}>
          <span className={styles.optionLabel}>
            {choice === 'CRAFT' ? t('manual.craft') : t('manual.buy')}
          </span>
          <span className={styles.optionPrice}>{priceText}</span>
        </span>
        <span className={styles.optionMeta}>
          {sources ? (
            <span className={styles.optionSources} title={sources}>
              {sources}
            </span>
          ) : noOffers ? (
            <span className={styles.optionSources}>{t('manual.noOffers')}</span>
          ) : null}
          {option && option.newWorlds > 0 ? (
            <span className={styles.newWorlds}>
              {t('manual.newWorlds', { count: option.newWorlds })}
            </span>
          ) : null}
        </span>
      </button>
    )
  }

  const renderAuto = () => {
    const active = mode === 'AUTO'
    return (
      <button
        type="button"
        className={`${styles.option} ${styles.optionAuto} ${active ? styles.optionActive : ''}`}
        aria-pressed={active}
        disabled={disabled}
        title={t('manual.autoHint')}
        onClick={() => onChange('AUTO')}
      >
        <span className={styles.optionHead}>
          <span className={styles.optionLabel}>{t('manual.auto')}</span>
        </span>
        <span className={styles.optionMeta}>
          <span className={styles.optionSources}>{t('manual.solverDecides')}</span>
        </span>
      </button>
    )
  }

  return (
    <div
      className={styles.row}
      data-kind={kind}
      data-mode={mode}
      data-fixed={fixed ? 'true' : undefined}
      data-depth={depth}
    >
      <span className={styles.itemCell}>
        {icon ? <ItemIcon src={icon} size={iconSize} /> : null}
        <span className={styles.itemText}>
          <span className={styles.itemName}>
            {name}
            {qualityEditable && onQualityChange ? (
              <QualityToggle hq={hq} name={name} onChange={onQualityChange} />
            ) : (
              <QualityBadge hq={hq} />
            )}
          </span>
          <span className={styles.quantityLine}>
            <span className={styles.quantity}>
              {t('manual.quantity', { count: quantity })}
            </span>
            {shared ? (
              <span className={styles.poolBadge}>
                {t('manual.sharedPool', { count: price.poolQuantity })}
              </span>
            ) : null}
          </span>
        </span>
      </span>

      <div className={styles.options} role="group" aria-label={label}>
        {craftable ? (
          <>
            {renderAuto()}
            {renderOption('BUY')}
            {renderOption('CRAFT')}
          </>
        ) : (
          <>
            {renderOption('BUY')}
            <span className={styles.gatherBadge}>
              {kind === 'child' ? t('manual.gatherOnly') : t('manual.onlyBuy')}
            </span>
          </>
        )}
      </div>
    </div>
  )
}

function flattenNodes(nodes: readonly ManualNode[]): ManualNode[] {
  const result: ManualNode[] = []
  const visit = (node: ManualNode) => {
    result.push(node)
    for (const child of node.children) {
      visit(child)
    }
  }
  for (const node of nodes) {
    visit(node)
  }
  return result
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
  const manualVariant = usePlannerStore((store) => store.manualVariant)
  const setLock = usePlannerStore((store) => store.setLock)
  const setManualChoice = usePlannerStore((store) => store.setManualChoice)
  const clearManualChoices = usePlannerStore((store) => store.clearManualChoices)
  const setManualVariant = usePlannerStore((store) => store.setManualVariant)
  const setQualityOverride = usePlannerStore((store) => store.setQualityOverride)
  const status = usePlannerStore((store) => store.status)
  const isRefreshing = usePlannerStore((store) => store.isRefreshing)
  const solverProgress = usePlannerStore((store) => store.solverProgress)
  const dirty = usePlannerStore((store) => store.dirty)
  const calculate = usePlannerStore((store) => store.calculate)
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

  const plan = plans[selectedPlan] ?? plans[0] ?? null
  // Quick estimates use the unlocked pricing model so a CRAFT lock cannot hide
  // the node's buy price. Fall back to the main model if pricing failed.
  const pricingSource = pricingModel ?? model
  const itemInfo = useMemo(
    () => new Map((pricingSource?.items ?? []).map((item) => [item.itemId, item])),
    [pricingSource],
  )
  const tree = useMemo(
    () =>
      pricingSource ? buildManualTree(pricingSource, targets, qualityOverrides, manualChoices) : [],
    [pricingSource, targets, qualityOverrides, manualChoices],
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

  // A plan restricts buying to its route; before the first plan all worlds are eligible.
  const routeWorldIds = useMemo(() => {
    if (!plan || !pricingSource) {
      return null
    }
    const ids = new Set<number>([homeWorldId])
    for (const name of plan.worlds) {
      const world = pricingSource.worlds.find((entry) => entry.name === name)
      if (world) {
        ids.add(world.id)
      }
    }
    return ids
  }, [plan, pricingSource, homeWorldId])

  const prices = useMemo(() => {
    if (!pricingSource) {
      return new Map<string, ManualRowPrice>()
    }
    return computeManualRowPrices({
      model: pricingSource,
      plan,
      tree,
      qualityOverrides,
      manualChoices,
      includeVendors,
      allowedPhysicalDcs,
      routeWorldIds,
    })
  }, [
    pricingSource,
    plan,
    tree,
    qualityOverrides,
    manualChoices,
    includeVendors,
    allowedPhysicalDcs,
    routeWorldIds,
  ])

  const icons = useItemIcons(
    flattenNodes(tree).map((node) => node.itemId),
    knownIcons,
  )

  if (craftStrategy !== 'MANUAL' || !pricingSource) {
    return null
  }

  const targetIds = new Set(targets.map((target) => target.itemId))
  const fixedCount = new Set(
    flattenNodes(tree)
      .filter((node) => node.craftable && node.mode !== 'AUTO')
      .map((node) => node.itemId),
  ).size

  const reset = () => {
    for (const target of targets) {
      setLock(target.itemId, 'AUTO')
    }
    clearManualChoices()
    setManualVariant('optimal')
  }

  // Non-craftable nodes are announced by the row badge instead; only the
  // HQ-specific warning needs a note of its own.
  const notice = (node: ManualNode) =>
    node.craftUnavailableBecauseHq ? (
      <p className={styles.note}>{t('manual.hqCraftUnavailable')}</p>
    ) : null

  const variantLabel =
    manualVariant === 'optimal' ? t('manual.minTotal') : t('manual.unitTotal')

  function renderNode(node: ManualNode, depth: number, path: string): ReactNode {
    const isTargetRow = depth === 0
    const isAlsoTarget = !isTargetRow && targetIds.has(node.itemId)
    const canToggleQuality =
      !isTargetRow && Boolean(itemInfo.get(node.itemId)?.canBeHq) && !targetIds.has(node.itemId)
    const recipe =
      node.children.length > 0 ? findRecipe(pricingSource!, node.itemId, node.hq) : undefined
    const runs = recipe
      ? Math.ceil(node.requiredQuantity / Math.max(1, recipe.yield))
      : 0
    const price = prices.get(manualSkuKey(node.itemId, node.hq))

    return (
      <>
        <ManualRow
          mode={node.mode}
          craftable={node.craftable}
          label={node.name}
          kind={isTargetRow ? 'target' : 'child'}
          depth={depth}
          icon={icons.get(node.itemId)}
          iconSize={isTargetRow ? 48 : 42}
          hq={node.hq}
          name={node.name}
          quantity={node.requiredQuantity}
          price={price}
          variant={manualVariant}
          disabled={isAlsoTarget}
          qualityEditable={canToggleQuality}
          onQualityChange={(next) => setQualityOverride(node.itemId, next)}
          onChange={(mode) => {
            if (isTargetRow) {
              setLock(node.itemId, mode)
            } else {
              setManualChoice(node.itemId, mode)
            }
          }}
        />
        {isAlsoTarget ? <p className={styles.note}>{t('manual.alsoTarget')}</p> : null}
        {notice(node)}
        {node.children.length > 0 && recipe ? (
          <div className={styles.recipeBlock} data-depth={depth + 1}>
            <div className={styles.recipeMeta}>
              <span className={styles.recipeTitle}>
                {t('manual.recipeTitle', { name: node.name })}
              </span>
              <span className={styles.recipeMetaText}>
                {t('manual.recipeMeta', { yield: recipe.yield, runs })}
              </span>
            </div>
            <ul className={styles.children} data-depth={depth + 1}>
              {node.children.map((child, index) => {
                const childPath = `${path}/${index}:${child.itemId}`
                return (
                  <li
                    key={childPath}
                    className={styles.child}
                    data-depth={depth + 1}
                    data-nested="true"
                  >
                    {renderNode(child, depth + 1, childPath)}
                  </li>
                )
              })}
            </ul>
          </div>
        ) : null}
      </>
    )
  }

  return (
    <section className={`card ${styles.panel}`} aria-labelledby="manual-title">
      <div className={styles.head}>
        <div className={styles.headText}>
          <h2 id="manual-title" className={styles.title}>
            {t('manual.title')}
          </h2>
          <p className="hint">{t('manual.hint')}</p>
          <p className={styles.context}>
            {plan
              ? t('manual.routeHint', { worlds: plan.worlds.join(', ') })
              : t('manual.estimateHint')}
          </p>
          <p className={styles.autoHint}>{t('manual.autoHint')}</p>
        </div>
        <div className={styles.headControls}>
          <span className={styles.fixedCount}>
            {t('manual.fixedCount', { count: fixedCount })}
          </span>
          <details className={styles.basis}>
            <summary className={styles.basisSummary}>
              {t('manual.variant')}: {variantLabel}
            </summary>
            <div
              className={styles.variantToggle}
              role="radiogroup"
              aria-label={t('manual.variant')}
            >
              {(['optimal', 'unit'] as const).map((variant) => {
                const selected = manualVariant === variant
                return (
                  <label
                    key={variant}
                    className={`${styles.variantOption}${
                      selected ? ` ${styles.variantOptionActive}` : ''
                    }`}
                  >
                    <input
                      type="radio"
                      name="manual-variant"
                      className={styles.variantInput}
                      value={variant}
                      checked={selected}
                      onChange={() => setManualVariant(variant)}
                    />
                    <span>
                      {variant === 'optimal' ? t('manual.minTotal') : t('manual.unitTotal')}
                    </span>
                  </label>
                )
              })}
            </div>
          </details>
          <button
            type="button"
            className={`btn ${styles.reset}`}
            onClick={reset}
            disabled={calculating}
          >
            {t('manual.reset')}
          </button>
        </div>
      </div>

      {dirty ? (
        <div className={styles.dirty} role="status">
          <span>{t('manual.dirty')}</span>
          <button
            type="button"
            className="btn btnPrimary"
            onClick={() => void calculate()}
            disabled={calculating}
          >
            {t('settings.recalculate')}
          </button>
        </div>
      ) : null}

      <ul className={styles.list}>
        {tree.map((node, index) => (
          <li key={`${node.itemId}-${index}`} className={styles.target}>
            {renderNode(node, 0, `${node.itemId}-${index}`)}
          </li>
        ))}
      </ul>
    </section>
  )
}
