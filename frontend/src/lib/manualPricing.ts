import type {
  PlanModelRecipe,
  PlanModelResponse,
  PlanOption,
  Quality,
} from '../api/types'
import {
  findRecipe,
  type ManualChoiceMode,
  type ManualChoices,
  type ManualNode,
} from './manual'
import {
  priceBuy,
  type BuyOptions,
  type PricedLot,
  type PriceMode,
  type PriceVariant,
} from './lots'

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
  /** Total pooled demand for this SKU, or the local row quantity when it has no pooled demand. */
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

interface CraftStep {
  recipe: PlanModelRecipe
  accountedRuns: number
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
 * Computes pooled manual prices for every visible SKU at every tree depth.
 *
 * Base demand starts from every target's requiredQuantity and propagates
 * through visible rows fixed to CRAFT recursively (yield-aware, fixed point).
 * AUTO and BUY rows stop base propagation; visible rows with zero base demand
 * are priced locally at their own requiredQuantity. Craft previews for
 * non-CRAFT rows evaluate a hypothetical scenario where that row is crafted,
 * starting from its existing demand (or local quantity) and propagating any
 * fixed CRAFT descendants. This keeps Buy/Craft option prices stable when the
 * row's own mode is toggled.
 *
 * Route-aware sourcing: with a route, in-route market lots are tried without
 * vendors first; each variant falls back to the global pool (including vendors
 * when enabled). Selected worlds outside the route are reported as newWorlds.
 */
export function computeManualRowPrices(input: {
  model: PlanModelResponse
  plan?: PlanOption | null
  tree: readonly ManualNode[]
  qualityOverrides: Record<number, Quality>
  manualChoices: ManualChoices
  includeVendors: boolean
  allowedPhysicalDcs?: ReadonlySet<string>
  routeWorldIds?: ReadonlySet<number> | null
}): Map<string, ManualRowPrice> {
  const {
    model,
    tree,
    qualityOverrides,
    includeVendors,
    allowedPhysicalDcs,
    routeWorldIds,
  } = input
  // Trees carry resolved modes and recipe selection is deterministic; these
  // inputs stay for call-site symmetry.
  void input.plan
  void input.manualChoices

  const visible = new Map<string, SkuInfo>()
  const modeByKey = new Map<string, ManualChoiceMode>()
  const visibleQuantity = new Map<string, number>()
  const allInfo = new Map<string, SkuInfo>()
  const infoFor = (itemId: number, hq: boolean): SkuInfo => ({ itemId, hq })
  const rememberInfo = (key: string, itemId: number, hq: boolean) => {
    if (!allInfo.has(key)) {
      allInfo.set(key, infoFor(itemId, hq))
    }
  }

  const visit = (node: ManualNode) => {
    const key = manualSkuKey(node.itemId, node.hq)
    if (!visible.has(key)) {
      visible.set(key, infoFor(node.itemId, node.hq))
    }
    if (!modeByKey.has(key)) {
      modeByKey.set(key, node.mode)
    }
    visibleQuantity.set(key, (visibleQuantity.get(key) ?? 0) + node.requiredQuantity)
    rememberInfo(key, node.itemId, node.hq)
    for (const child of node.children) {
      visit(child)
    }
  }

  const demand = new Map<string, number>()
  for (const target of tree) {
    const key = manualSkuKey(target.itemId, target.hq)
    demand.set(key, (demand.get(key) ?? 0) + target.requiredQuantity)
    visit(target)
  }

  const propagate = (
    targetDemand: Map<string, number>,
    steps: Map<string, CraftStep>,
  ) => {
    // Bounded passes converge for acyclic recipe data; cycles stop at the bound.
    for (let pass = 0; pass <= steps.size; pass += 1) {
      let changed = false
      for (const [stepKey, step] of steps) {
        const runs = Math.ceil(
          (targetDemand.get(stepKey) ?? 0) / Math.max(1, step.recipe.yield),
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
          rememberInfo(ingredientKey, ingredient.itemId, hq)
          targetDemand.set(
            ingredientKey,
            (targetDemand.get(ingredientKey) ?? 0) + ingredient.amount * delta,
          )
        }
      }
      if (!changed) {
        break
      }
    }
  }

  const baseSteps = new Map<string, CraftStep>()
  for (const [key, info] of visible) {
    if (modeByKey.get(key) !== 'CRAFT') {
      continue
    }
    const recipe = findRecipe(model, info.itemId, info.hq)
    if (!recipe) {
      continue
    }
    baseSteps.set(key, { recipe, accountedRuns: 0 })
  }
  propagate(demand, baseSteps)

  const baseOptions: BuyOptions = { includeVendors, allowedPhysicalDcs }

  const priceBuySet = (itemId: number, hq: boolean, quantity: number): InternalSet => {
    if (routeWorldIds != null) {
      // In-route market lots are preferred; vendors must not mask the global
      // market fallback (which may report outside-route worlds).
      const route = priceBuy(model, itemId, hq, quantity, {
        ...baseOptions,
        includeVendors: false,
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

  const baseBuyPools = new Map<string, InternalSet>()
  for (const [key, quantity] of demand) {
    if (quantity <= 0) {
      continue
    }
    const info = allInfo.get(key)
    if (!info) {
      continue
    }
    baseBuyPools.set(key, priceBuySet(info.itemId, info.hq, quantity))
  }

  const effectiveQuantity = new Map<string, number>()
  const rowBuyPools = new Map<string, InternalSet>()
  for (const [key, info] of visible) {
    const pooled = demand.get(key) ?? 0
    const quantity = pooled > 0 ? pooled : (visibleQuantity.get(key) ?? 0)
    effectiveQuantity.set(key, quantity)
    if (quantity <= 0) {
      rowBuyPools.set(key, emptySet())
      continue
    }
    rowBuyPools.set(
      key,
      baseBuyPools.get(key) ?? priceBuySet(info.itemId, info.hq, quantity),
    )
  }

  interface CraftContext {
    demand: ReadonlyMap<string, number>
    buyPoolFor: (key: string, info: SkuInfo) => InternalSet | undefined
  }

  const baseCraftContext: CraftContext = {
    demand,
    buyPoolFor: (key) => baseBuyPools.get(key),
  }

  const scenarioContextFor = (
    rootKey: string,
    rootRecipe: PlanModelRecipe,
    rootQuantity: number,
  ): CraftContext => {
    const scenarioDemand = new Map(demand)
    if ((scenarioDemand.get(rootKey) ?? 0) <= 0) {
      scenarioDemand.set(rootKey, rootQuantity)
    }
    const steps = new Map<string, CraftStep>()
    for (const [visibleKey, visibleInfo] of visible) {
      if (visibleKey === rootKey || modeByKey.get(visibleKey) !== 'CRAFT') {
        continue
      }
      const visibleRecipe = findRecipe(model, visibleInfo.itemId, visibleInfo.hq)
      if (!visibleRecipe) {
        continue
      }
      const baseRuns = Math.ceil(
        (demand.get(visibleKey) ?? 0) / Math.max(1, visibleRecipe.yield),
      )
      steps.set(visibleKey, { recipe: visibleRecipe, accountedRuns: baseRuns })
    }
    steps.set(rootKey, { recipe: rootRecipe, accountedRuns: 0 })
    propagate(scenarioDemand, steps)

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
    const recipe = findRecipe(model, info.itemId, info.hq)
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
      const ingredientInfo: SkuInfo = { itemId: ingredient.itemId, hq }
      let chosen: InternalOption
      let effectiveUnit: number

      if (ingredientDemand > 0) {
        const ingredientRecipe = findRecipe(model, ingredient.itemId, hq)
        if (modeByKey.get(ingredientKey) === 'CRAFT' && ingredientRecipe) {
          const nested = craftRec(
            ingredientKey,
            ingredientInfo,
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
          const buy = ctx.buyPoolFor(ingredientKey, ingredientInfo)?.[mode]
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
    const recipe = findRecipe(model, info.itemId, info.hq)
    if (!recipe) {
      craftPools.set(key, emptySet())
      continue
    }
    const pooled = demand.get(key) ?? 0
    const ctx =
      modeByKey.get(key) === 'CRAFT' && pooled > 0
        ? baseCraftContext
        : scenarioContextFor(
            key,
            recipe,
            pooled > 0 ? pooled : (visibleQuantity.get(key) ?? 0),
          )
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
      poolQuantity: effectiveQuantity.get(key) ?? 0,
      buy: publicSet(rowBuyPools.get(key)),
      craft: publicSet(craftPools.get(key)),
    })
  }
  return result
}
