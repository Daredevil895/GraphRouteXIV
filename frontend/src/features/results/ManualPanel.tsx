import { useId, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { PlanModelItem, PlanModelRecipe, Quality } from '../../api/types'
import { ItemIcon } from '../../components/ItemIcon'
import { QualityBadge } from '../../components/QualityBadge'
import { useItemIcons } from '../../hooks/useItemIcons'
import { formatGil } from '../../lib/format'
import {
  buildManualTree,
  findRecipe,
  type ManualMode,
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
  mode: ManualMode
  craftable: boolean
  label: string
  kind: 'target' | 'child'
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
  hasRecipe?: boolean
  expanded?: boolean
  detailsId?: string
  onToggleDetails?: () => void
  onChange: (mode: ManualMode) => void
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
  hasRecipe,
  expanded,
  detailsId,
  onToggleDetails,
  onChange,
}: ManualRowProps) {
  const { t, i18n } = useTranslation()
  const sourceName = (source: string) => (source === 'NPC' ? t('manual.npc') : source)
  const shared = price !== undefined && price.poolQuantity > quantity

  const renderOption = (choice: ManualMode) => {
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

  return (
    <div className={styles.row}>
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

      {kind === 'child' && hasRecipe ? (
        <button
          type="button"
          className={styles.detailsButton}
          aria-expanded={expanded}
          aria-controls={detailsId}
          aria-label={t('manual.recipe')}
          title={t('manual.recipe')}
          onClick={onToggleDetails}
        >
          <svg
            className={`${styles.chevron} ${expanded ? styles.chevronOpen : ''}`}
            width="14"
            height="14"
            viewBox="0 0 16 16"
            aria-hidden="true"
          >
            <path
              d="M4 6l4 4 4-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      ) : (
        <span className={styles.detailsSpacer} aria-hidden="true" />
      )}
    </div>
  )
}

interface RecipeDetailsProps {
  id: string
  recipe: PlanModelRecipe
  requiredQuantity: number
  ownerName: string
  nested: boolean
  itemInfo: Map<number, PlanModelItem>
  visibleChildIds: Set<number>
  qualityOverrides: Record<number, Quality>
  onQualityChange: (itemId: number, hq: boolean) => void
}

/** Direct materials for the row's quantity using the chosen recipe. */
function RecipeDetails({
  id,
  recipe,
  requiredQuantity,
  ownerName,
  nested,
  itemInfo,
  visibleChildIds,
  qualityOverrides,
  onQualityChange,
}: RecipeDetailsProps) {
  const { t } = useTranslation()
  const runs = Math.max(1, Math.ceil(requiredQuantity / (recipe.yield || 1)))
  const panelClass = `${styles.recipePanel}${nested ? ` ${styles.recipePanelNested}` : ''}`

  return (
    <div
      id={id}
      className={panelClass}
      role="region"
      aria-label={t('manual.recipeDetails')}
      data-nested={nested ? 'true' : undefined}
    >
      <div className={styles.recipeMeta}>
        <span className={styles.recipeTitle}>
          {t('manual.recipeTitle', { name: ownerName })}
        </span>
        <span className={styles.recipeMetaText}>
          {t('manual.recipeMeta', { yield: recipe.yield, runs })}
        </span>
      </div>
      <ul className={styles.materials}>
        {recipe.ingredients.map((ingredient) => {
          const item = itemInfo.get(ingredient.itemId)
          const name = item?.name ?? `#${ingredient.itemId}`
          const hq = qualityOverrides[ingredient.itemId] === 'HQ'
          const editable = Boolean(item?.canBeHq) && !visibleChildIds.has(ingredient.itemId)
          return (
            <li key={ingredient.itemId} className={styles.material}>
              <span className={styles.materialIcon}>
                <ItemIcon src={item?.iconUrl ?? null} size={42} />
              </span>
              <span className={styles.materialName}>{name}</span>
              <span className={styles.materialQuality}>
                {editable ? (
                  <QualityToggle
                    hq={hq}
                    name={name}
                    onChange={(next) => onQualityChange(ingredient.itemId, next)}
                  />
                ) : (
                  <QualityBadge hq={hq} />
                )}
              </span>
              <span className={styles.materialQty}>×{ingredient.amount * runs}</span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function nodeKey(node: ManualNode): string {
  // Identity for the expanded recipe stays stable when NQ/HQ is toggled.
  return String(node.itemId)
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
  // Children keep the one-open-at-a-time behaviour.
  const [expandedChildKey, setExpandedChildKey] = useState<string | null>(null)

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
      pricingSource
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
    tree.flatMap((node) => [node.itemId, ...node.children.map((child) => child.itemId)]),
    knownIcons,
  )

  if (craftStrategy !== 'MANUAL' || !pricingSource) {
    return null
  }

  const targetIds = new Set(targets.map((target) => target.itemId))
  const visibleChildIds = new Set(
    tree.flatMap((node) => node.children.map((child) => child.itemId)),
  )

  const reset = () => {
    for (const target of targets) {
      setLock(target.itemId, 'AUTO')
    }
    clearManualChoices()
    setManualVariant('optimal')
  }

  const toggleChildDetails = (key: string) =>
    setExpandedChildKey((current) => (current === key ? null : key))

  // Non-craftable nodes are announced by the row badge instead; only the
  // HQ-specific warning needs a note of its own.
  const notice = (node: ManualNode) =>
    node.craftUnavailableBecauseHq ? (
      <p className={styles.note}>{t('manual.hqCraftUnavailable')}</p>
    ) : null

  const variantLabel =
    manualVariant === 'optimal' ? t('manual.minTotal') : t('manual.unitTotal')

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
        </div>
        <div className={styles.headControls}>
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
        {tree.map((node) => {
          const price = prices.get(manualSkuKey(node.itemId, node.hq))
          const key = nodeKey(node)
          return (
            <li key={key} className={styles.target}>
              <ManualRow
                mode={node.mode}
                craftable={node.craftable}
                label={node.name}
                kind="target"
                icon={icons.get(node.itemId)}
                iconSize={48}
                hq={node.hq}
                name={node.name}
                quantity={node.requiredQuantity}
                price={price}
                variant={manualVariant}
                onChange={(mode) => setLock(node.itemId, mode)}
              />
              {notice(node)}

              {node.mode === 'CRAFT' && node.children.length > 0 ? (
                <ul className={styles.children}>
                  {node.children.map((child, index) => {
                    const childPrice = prices.get(manualSkuKey(child.itemId, child.hq))
                    const childIsTarget = targetIds.has(child.itemId)
                    const childKey = `${key}:child:${index}:${nodeKey(child)}`
                    const childDetailsId = `manual-recipe-${childKey}`
                    const childRecipe = findRecipe(
                      pricingSource,
                      child.itemId,
                      child.hq,
                      plan ?? undefined,
                    )
                    const childHasRecipe = child.mode === 'CRAFT' && childRecipe !== undefined
                    const childExpanded = expandedChildKey === childKey && childHasRecipe
                    const childHqCapable = itemInfo.get(child.itemId)?.canBeHq ?? false
                    return (
                      <li key={childKey} className={styles.child}>
                        <ManualRow
                          mode={child.mode}
                          craftable={child.craftable}
                          label={child.name}
                          kind="child"
                          icon={icons.get(child.itemId)}
                          iconSize={42}
                          hq={child.hq}
                          name={child.name}
                          quantity={child.requiredQuantity}
                          price={childPrice}
                          variant={manualVariant}
                          disabled={childIsTarget}
                          qualityEditable={childHqCapable && !childIsTarget}
                          onQualityChange={(next) =>
                            setQualityOverride(child.itemId, next)
                          }
                          hasRecipe={childHasRecipe}
                          expanded={childExpanded}
                          detailsId={childDetailsId}
                          onToggleDetails={() => toggleChildDetails(childKey)}
                          onChange={(mode) => {
                            setManualChoice(child.itemId, mode)
                            if (mode === 'BUY') {
                              setExpandedChildKey((current) =>
                                current === childKey ? null : current,
                              )
                            }
                          }}
                        />
                        {childIsTarget ? (
                          <p className={styles.note}>{t('manual.alsoTarget')}</p>
                        ) : null}
                        {notice(child)}
                        {childExpanded && childRecipe ? (
                          <RecipeDetails
                            id={childDetailsId}
                            recipe={childRecipe}
                            requiredQuantity={child.requiredQuantity}
                            ownerName={child.name}
                            nested
                            itemInfo={itemInfo}
                            visibleChildIds={visibleChildIds}
                            qualityOverrides={qualityOverrides}
                            onQualityChange={setQualityOverride}
                          />
                        ) : null}
                      </li>
                    )
                  })}
                </ul>
              ) : null}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
