import type {
  PlanModelRecipe,
  PlanModelResponse,
  PlanOption,
  Quality,
} from '../api/types'
import { findRecipe, type ManualMode, type ManualNode } from './manual'
import { priceBuy, type BuyOptions, type PricedLot, type PriceMode, type PriceVariant } from './lots'

export interface ManualOptionPrice {
  total: number | null
  /** Chosen buy lots; craft options keep this empty. */
  lots: PricedLot[]
  /** Distinct source names (market world names, or 'NPC' for vendors). */
  sources: string[]
  /** Distinct source worlds outside the selected route; 0 when no route is set. */
  newWorlds: number
}

export interface ManualPriceSet {
  optimal: ManualOptionPrice
  unit: ManualOptionPrice
}

export interface ManualRowPrice {
  itemId: number
  hq: boolean
  /** Total required across every target/use sharing this SKU. */
  poolQuantity: number
  buy: ManualPriceSet
  craft: ManualPriceSet
}

export function manualSkuKey(itemId: number, hq: boolean): string {
  return `${itemId}:${hq ? 'HQ' : 'NQ'}`
}

interface SkuInfo {
  itemId: number
  hq: boolean
}

interface InternalOption {
  total: number | null
  lots: PricedLot[]
  sources: Set<string>
  outside: Set<string>
}

interface InternalSet {
  optimal: InternalOption
  unit: InternalOption
}

function emptyOption(): InternalOption {
  return { total: null, lots: [], sources: new Set(), outside: new Set() }
}

function emptySet(): InternalSet {
  return { optimal: emptyOption(), unit: emptyOption() }
}

function fromVariant(
  variant: PriceVariant | null,
  routeWorldIds?: ReadonlySet<number> | null,
): InternalOption {
  if (!variant) {
    return emptyOption()
  }
  const sources = new Set<string>()
  const outside = new Set<string>()
  for (const lot of variant.lots) {
    sources.add(lot.world)
    if (routeWorldIds != null && lot.worldId !== 0 && !routeWorldIds.has(lot.worldId)) {
      outside.add(lot.world)
    }
  }
  return { total: variant.total, lots: variant.lots, sources, outside }
}

function publicOption(option: InternalOption): ManualOptionPrice {
  return {
    total: option.total,
    lots: option.lots,
    sources: [...option.sources],
    newWorlds: option.outside.size,
  }
}

function publicSet(set: InternalSet | undefined): ManualPriceSet {
  const value = set ?? emptySet()
  return { optimal: publicOption(value.optimal), unit: publicOption(value.unit) }
}

/**
 * Computes pooled manual prices for every visible SKU (targets and their direct
 * children). Demand is pooled across all targets and craft uses of the same
 * SKU, so a shared ingredient is priced once against its single total demand
 * and each consumer pays its share of that pool cost (total / poolQuantity).
 *
 * Buy pools are computed for every demanded key, including level-3 ingredients
 * that are never displayed. Craft previews for visible keys that are not
 * currently crafted price their otherwise-undemanded ingredients locally at
 * exactly the needed quantity; this is only a hypothetical estimate.
 *
 * Route-aware sourcing: when `routeWorldIds` is present, each buy tries the
 * route-scoped lots first and falls back to the global eligible pool only when
 * the route has no offers for that variant; selected worlds outside the route
 * are reported via `newWorlds`.
 */
export function computeManualRowPrices(input: {
  model: PlanModelResponse
  plan: PlanOption | null
  tree: readonly ManualNode[]
  qualityOverrides: Record<number, Quality>
  manualChoices: Record<number, ManualMode>
  includeVendors: boolean
  allowedPhysicalDcs?: ReadonlySet<string>
  routeWorldIds?: ReadonlySet<number> | null
}): Map<string, ManualRowPrice> {
  const {
    model,
    plan,
    tree,
    qualityOverrides,
    includeVendors,
    allowedPhysicalDcs,
    routeWorldIds,
  } = input
  // Tree nodes already carry resolved modes; manualChoices is kept for call-site symmetry.
  void input.manualChoices
  const recipePlan = plan ?? undefined

  const visible = new Map<string, SkuInfo>()
  const allInfo = new Map<string, SkuInfo>()
  const modeByKey = new Map<string, ManualMode>()
  const demand = new Map<string, number>()
  const childKeys = new Set<string>()
  const infoFor = (itemId: number, hq: boolean): SkuInfo => ({ itemId, hq })

  for (const target of tree) {
    const key = manualSkuKey(target.itemId, target.hq)
    const info = infoFor(target.itemId, target.hq)
    visible.set(key, info)
    allInfo.set(key, info)
    modeByKey.set(key, target.mode)
    demand.set(key, (demand.get(key) ?? 0) + target.requiredQuantity)
  }
  for (const target of tree) {
    for (const child of target.children) {
      const key = manualSkuKey(child.itemId, child.hq)
      const info = infoFor(child.itemId, child.hq)
      if (!visible.has(key)) {
        visible.set(key, info)
      }
      allInfo.set(key, info)
      if (!modeByKey.has(key)) {
        modeByKey.set(key, child.mode)
      }
      childKeys.add(key)
      demand.set(key, (demand.get(key) ?? 0) + child.requiredQuantity)
    }
  }

  // Level-3 ingredients of crafted direct children join the demand pool; they
  // are always bought (no deeper crafts).
  for (const key of childKeys) {
    if (modeByKey.get(key) !== 'CRAFT') {
      continue
    }
    const info = visible.get(key)!
    const recipe = findRecipe(model, info.itemId, info.hq, recipePlan)
    if (!recipe) {
      continue
    }
    const runs = Math.ceil((demand.get(key) ?? 0) / Math.max(1, recipe.yield))
    for (const ingredient of recipe.ingredients) {
      const hq = qualityOverrides[ingredient.itemId] === 'HQ'
      const ingredientKey = manualSkuKey(ingredient.itemId, hq)
      allInfo.set(ingredientKey, infoFor(ingredient.itemId, hq))
      demand.set(
        ingredientKey,
        (demand.get(ingredientKey) ?? 0) + ingredient.amount * runs,
      )
    }
  }

  const baseOptions: BuyOptions = { includeVendors, allowedPhysicalDcs }

  const priceBuySet = (itemId: number, hq: boolean, quantity: number): InternalSet => {
    if (routeWorldIds != null) {
      const route = priceBuy(model, itemId, hq, quantity, {
        ...baseOptions,
        allowedWorldIds: routeWorldIds,
      })
      const global = priceBuy(model, itemId, hq, quantity, baseOptions)
      return {
        optimal: fromVariant(route.optimal ?? global.optimal, routeWorldIds),
        unit: fromVariant(route.unit ?? global.unit, routeWorldIds),
      }
    }
    const global = priceBuy(model, itemId, hq, quantity, baseOptions)
    return {
      optimal: fromVariant(global.optimal, null),
      unit: fromVariant(global.unit, null),
    }
  }

  const buyPools = new Map<string, InternalSet>()
  for (const [key, quantity] of demand) {
    if (quantity <= 0) {
      continue
    }
    const info = allInfo.get(key)
    if (!info) {
      continue
    }
    buyPools.set(key, priceBuySet(info.itemId, info.hq, quantity))
  }

  interface CraftContext {
    demand: ReadonlyMap<string, number>
    buyPoolFor: (key: string, info: SkuInfo) => InternalSet | undefined
  }

  const baseCraftContext: CraftContext = {
    demand,
    buyPoolFor: (key) => buyPools.get(key),
  }

  const scenarioContextFor = (
    rootKey: string,
    rootRecipe: PlanModelRecipe,
  ): CraftContext => {
    const scenarioDemand = new Map(demand)
    // The root row is currently BUY, so its recipe needs are absent from base
    // demand. CRAFT keys already contributed their base runs; add only extra
    // runs caused when scenario demand reaches them.
    const craftSteps = new Map<
      string,
      { recipe: PlanModelRecipe; accountedRuns: number }
    >()
    const addStep = (
      stepKey: string,
      recipe: PlanModelRecipe,
      accountedRuns: number,
    ) => {
      craftSteps.set(stepKey, { recipe, accountedRuns })
    }
    addStep(rootKey, rootRecipe, 0)
    for (const [visibleKey, visibleInfo] of visible) {
      if (visibleKey === rootKey || modeByKey.get(visibleKey) !== 'CRAFT') {
        continue
      }
      const visibleRecipe = findRecipe(
        model,
        visibleInfo.itemId,
        visibleInfo.hq,
        recipePlan,
      )
      if (!visibleRecipe) {
        continue
      }
      const baseRuns = Math.ceil(
        (demand.get(visibleKey) ?? 0) / Math.max(1, visibleRecipe.yield),
      )
      addStep(visibleKey, visibleRecipe, baseRuns)
    }

    // Recipe cycles cannot occur in game data, so bounded passes converge.
    for (let pass = 0; pass <= craftSteps.size; pass += 1) {
      let changed = false
      for (const [stepKey, step] of craftSteps) {
        const runs = Math.ceil(
          (scenarioDemand.get(stepKey) ?? 0) / Math.max(1, step.recipe.yield),
        )
        const delta = runs - step.accountedRuns
        if (delta <= 0) {
          continue
        }
        step.accountedRuns = runs
        changed = true
        for (const ingredient of step.recipe.ingredients) {
          const hq = qualityOverrides[ingredient.itemId] === 'HQ'
          const ingredientKey = manualSkuKey(ingredient.itemId, hq)
          scenarioDemand.set(
            ingredientKey,
            (scenarioDemand.get(ingredientKey) ?? 0) + ingredient.amount * delta,
          )
        }
      }
      if (!changed) {
        break
      }
    }

    const scenarioBuyPools = new Map<string, InternalSet>()
    return {
      demand: scenarioDemand,
      buyPoolFor: (ingredientKey, ingredientInfo) => {
        let pool = scenarioBuyPools.get(ingredientKey)
        if (!pool) {
          const quantity = scenarioDemand.get(ingredientKey) ?? 0
          if (quantity <= 0) {
            return undefined
          }
          pool = priceBuySet(ingredientInfo.itemId, ingredientInfo.hq, quantity)
          scenarioBuyPools.set(ingredientKey, pool)
        }
        return pool
      },
    }
  }

  const craftRec = (
    key: string,
    info: SkuInfo,
    mode: PriceMode,
    stack: Set<string>,
    ctx: CraftContext,
  ): InternalOption | null => {
    if (stack.has(key)) {
      return null
    }
    const recipe = findRecipe(model, info.itemId, info.hq, recipePlan)
    if (!recipe) {
      return null
    }
    const runs = Math.ceil(
      (ctx.demand.get(key) ?? 0) / Math.max(1, recipe.yield),
    )
    const nextStack = new Set(stack)
    nextStack.add(key)
    const sources = new Set<string>()
    const outside = new Set<string>()
    let total = 0

    for (const ingredient of recipe.ingredients) {
      const needed = ingredient.amount * runs
      if (needed <= 0) {
        continue
      }
      const hq = qualityOverrides[ingredient.itemId] === 'HQ'
      const ingredientKey = manualSkuKey(ingredient.itemId, hq)
      const ingredientDemand = ctx.demand.get(ingredientKey) ?? 0
      let chosen: InternalOption
      let effectiveUnit: number

      if (ingredientDemand > 0) {
        const ingredientRecipe = findRecipe(model, ingredient.itemId, hq, recipePlan)
        if (modeByKey.get(ingredientKey) === 'CRAFT' && ingredientRecipe) {
          const nested = craftRec(
            ingredientKey,
            { itemId: ingredient.itemId, hq },
            mode,
            nextStack,
            ctx,
          )
          if (!nested || nested.total === null) {
            return null
          }
          chosen = nested
          effectiveUnit = nested.total / ingredientDemand
        } else {
          const buy = ctx.buyPoolFor(ingredientKey, {
            itemId: ingredient.itemId,
            hq,
          })?.[mode]
          if (!buy || buy.total === null) {
            return null
          }
          chosen = buy
          effectiveUnit = buy.total / ingredientDemand
        }
      } else {
        const local = priceBuySet(ingredient.itemId, hq, needed)[mode]
        if (local.total === null) {
          return null
        }
        chosen = local
        effectiveUnit = local.total / needed
      }

      total += needed * effectiveUnit
      for (const source of chosen.sources) {
        sources.add(source)
      }
      for (const world of chosen.outside) {
        outside.add(world)
      }
    }

    return { total, lots: [], sources, outside }
  }

  const craftPools = new Map<string, InternalSet>()
  for (const [key, info] of visible) {
    const recipe = findRecipe(model, info.itemId, info.hq, recipePlan)
    if (!recipe) {
      craftPools.set(key, emptySet())
      continue
    }
    const ctx =
      modeByKey.get(key) === 'CRAFT'
        ? baseCraftContext
        : scenarioContextFor(key, recipe)
    craftPools.set(key, {
      optimal: craftRec(key, info, 'optimal', new Set(), ctx) ?? emptyOption(),
      unit: craftRec(key, info, 'unit', new Set(), ctx) ?? emptyOption(),
    })
  }

  const result = new Map<string, ManualRowPrice>()
  for (const [key, info] of visible) {
    result.set(key, {
      itemId: info.itemId,
      hq: info.hq,
      poolQuantity: demand.get(key) ?? 0,
      buy: publicSet(buyPools.get(key)),
      craft: publicSet(craftPools.get(key)),
    })
  }
  return result
}
