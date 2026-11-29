import type {
  PlanModelRecipe,
  PlanModelResponse,
  PlanOption,
  Quality,
} from '../api/types'
import { marketTaxFor, resolveMarketTaxPercent } from './tax'

/** Manual choice for a single displayed node (target or direct subcraft). */
export type ManualMode = 'BUY' | 'CRAFT'

/** Minimal target shape needed by the tree builder (`Target` is structurally compatible). */
export interface ManualTargetInput {
  itemId: number
  quantity: number
  lock: 'AUTO' | ManualMode
  quality: Quality
}

export interface ManualNode {
  itemId: number
  name: string
  hq: boolean
  requiredQuantity: number
  craftable: boolean
  craftUnavailableBecauseHq: boolean
  mode: ManualMode
  /** Direct craftable ingredients only; level 3+ is intentionally never built. */
  children: ManualNode[]
}

export interface ManualComparison {
  buy: number | null
  craft: number | null
  error?: string
}

export interface ManualSeed {
  targetLocks: Record<number, ManualMode>
  choices: Record<number, ManualMode>
}

const MAX_DEPTH = 8

function hasRecipeFor(model: PlanModelResponse, itemId: number): boolean {
  return model.recipes.some((recipe) => recipe.resultItemId === itemId)
}

function hqCapable(recipe: PlanModelRecipe): boolean {
  return recipe.canHq !== false
}

/**
 * Picks the recipe for a SKU. A recipe actually used by the plan wins (same
 * itemId + quality); otherwise the first HQ-capable recipe is preferred.
 */
export function findRecipe(
  model: PlanModelResponse,
  itemId: number,
  hq: boolean,
  plan?: PlanOption,
): PlanModelRecipe | undefined {
  const candidates = model.recipes.filter((recipe) => recipe.resultItemId === itemId)
  if (candidates.length === 0) {
    return undefined
  }

  const used = plan?.crafts.find((craft) => craft.itemId === itemId && craft.hq === hq)
  if (used) {
    const match = candidates.find((recipe) => recipe.id === used.recipeId)
    if (match && (!hq || hqCapable(match))) {
      return match
    }
  }

  if (hq) {
    return candidates.find(hqCapable)
  }
  return candidates.find(hqCapable) ?? candidates[0]
}

/** True when the SKU can be produced (an HQ craft needs an HQ-capable recipe). */
export function canCraft(
  model: PlanModelResponse,
  itemId: number,
  hq: boolean,
): boolean {
  return findRecipe(model, itemId, hq) !== undefined
}

function itemName(model: PlanModelResponse, plan: PlanOption, itemId: number): string {
  const fromModel = model.items.find((item) => item.itemId === itemId)?.name
  if (fromModel) {
    return fromModel
  }
  const craft = plan.crafts.find((entry) => entry.itemId === itemId)
  if (craft) {
    return craft.itemName
  }
  const purchase = plan.purchases.find((entry) => entry.itemId === itemId)
  return purchase?.itemName ?? `#${itemId}`
}

function planMode(plan: PlanOption, itemId: number, hq: boolean): ManualMode | undefined {
  if (plan.crafts.some((craft) => craft.itemId === itemId && craft.hq === hq)) {
    return 'CRAFT'
  }
  if (plan.purchases.some((purchase) => purchase.itemId === itemId && purchase.hq === hq)) {
    return 'BUY'
  }
  return undefined
}

function planFallbackMode(plan: PlanOption, itemId: number): ManualMode {
  if (plan.crafts.some((craft) => craft.itemId === itemId)) {
    return 'CRAFT'
  }
  return 'BUY'
}

function targetModeFor(
  plan: PlanOption,
  target: ManualTargetInput,
  recipe: PlanModelRecipe | undefined,
): ManualMode {
  if (!recipe) {
    return 'BUY'
  }
  return target.lock !== 'AUTO' ? target.lock : planFallbackMode(plan, target.itemId)
}

/**
 * ItemIds that belong to the level-1/2 manual tree: every target plus the
 * direct craftable ingredients of targets that are actually crafted.
 */
export function collectManualItemIds(
  model: PlanModelResponse,
  plan: PlanOption,
  targets: readonly ManualTargetInput[],
): Set<number> {
  const ids = new Set<number>()
  for (const target of targets) {
    ids.add(target.itemId)
    const hq = target.quality === 'HQ'
    const recipe = findRecipe(model, target.itemId, hq, plan)
    if (targetModeFor(plan, target, recipe) !== 'CRAFT' || !recipe) {
      continue
    }
    for (const ingredient of recipe.ingredients) {
      if (hasRecipeFor(model, ingredient.itemId)) {
        ids.add(ingredient.itemId)
      }
    }
  }
  return ids
}

/**
 * Builds the level-1/2 manual tree: every target plus its direct craftable
 * ingredients. Level 3+ never becomes a node — the solver decides it.
 */
export function buildManualTree(
  model: PlanModelResponse,
  plan: PlanOption,
  targets: readonly ManualTargetInput[],
  qualityOverrides: Record<number, Quality>,
  manualChoices: Record<number, ManualMode> = {},
): ManualNode[] {
  return targets.map((target) => {
    const hq = target.quality === 'HQ'
    const recipe = findRecipe(model, target.itemId, hq, plan)
    const craftable = recipe !== undefined
    const craftUnavailableBecauseHq = !craftable && hq && hasRecipeFor(model, target.itemId)

    const craftUsed = plan.crafts.find(
      (craft) => craft.itemId === target.itemId && craft.hq === hq,
    )
    const parentRuns = craftUsed
      ? craftUsed.runs
      : recipe
        ? Math.max(1, Math.ceil(target.quantity / Math.max(1, recipe.yield)))
        : 1

    const targetMode = targetModeFor(plan, target, recipe)

    const children: ManualNode[] = []
    // A bought target excludes its recipe, so it must not show subcraft toggles.
    if (recipe && craftable && targetMode === 'CRAFT') {
      for (const ingredient of recipe.ingredients) {
        if (!hasRecipeFor(model, ingredient.itemId)) {
          continue
        }
        const subHq = qualityOverrides[ingredient.itemId] === 'HQ'
        const subRecipe = findRecipe(model, ingredient.itemId, subHq, plan)
        const subCraftable = subRecipe !== undefined
        const subHqUnavailable =
          !subCraftable && subHq && hasRecipeFor(model, ingredient.itemId)

        const subMode: ManualMode = subCraftable
          ? (manualChoices[ingredient.itemId] ?? planFallbackMode(plan, ingredient.itemId))
          : 'BUY'

        children.push({
          itemId: ingredient.itemId,
          name: itemName(model, plan, ingredient.itemId),
          hq: subHq,
          requiredQuantity: ingredient.amount * parentRuns,
          craftable: subCraftable,
          craftUnavailableBecauseHq: subHqUnavailable,
          mode: subMode,
          children: [],
        })
      }
    }

    return {
      itemId: target.itemId,
      name: itemName(model, plan, target.itemId),
      hq,
      requiredQuantity: target.quantity,
      craftable,
      craftUnavailableBecauseHq,
      mode: targetMode,
      children,
    }
  })
}

/**
 * Picks the manual choices that reproduce the current plan. Targets go into
 * the per-target lock; direct subcrafts go into the manual choice map.
 */
export function seedManualChoices(
  model: PlanModelResponse,
  plan: PlanOption,
  targets: readonly ManualTargetInput[],
  qualityOverrides: Record<number, Quality>,
): ManualSeed {
  const targetLocks: Record<number, ManualMode> = {}
  const choices: Record<number, ManualMode> = {}
  const targetIds = new Set(targets.map((target) => target.itemId))

  for (const target of targets) {
    const hq = target.quality === 'HQ'
    const targetMode = planMode(plan, target.itemId, hq)
    if (targetMode) {
      targetLocks[target.itemId] = targetMode
    }

    const recipe = findRecipe(model, target.itemId, hq, plan)
    if (!recipe) {
      continue
    }
    for (const ingredient of recipe.ingredients) {
      if (targetIds.has(ingredient.itemId) || !hasRecipeFor(model, ingredient.itemId)) {
        continue
      }
      const subHq = qualityOverrides[ingredient.itemId] === 'HQ'
      const subMode = planMode(plan, ingredient.itemId, subHq)
      if (subMode) {
        choices[ingredient.itemId] = subMode
      }
    }
  }

  return { targetLocks, choices }
}

/**
 * Cheapest effective unit price for a SKU; `null` when neither lots nor
 * vendors supply it. Market lots include the configured tax; the tax is
 * approximated per unit (`floor(unitPrice * percent / 100)`), whereas the real
 * solver rounds the tax on the whole purchase line. NPC vendors stay untaxed.
 */
export function estimateBuy(
  model: PlanModelResponse,
  itemId: number,
  hq: boolean,
): number | null {
  let cheapest: number | null = null
  const marketTaxPercent = resolveMarketTaxPercent(model.marketTaxPercent)
  const consider = (price: number, taxed: boolean) => {
    if (!Number.isFinite(price) || price < 0) {
      return
    }
    const effective = taxed ? price + marketTaxFor(price, marketTaxPercent) : price
    cheapest = cheapest === null ? effective : Math.min(cheapest, effective)
  }

  for (const lot of model.lots) {
    if (lot.itemId === itemId && lot.hq === hq) {
      consider(lot.pricePerUnit, true)
    }
  }

  if (!hq) {
    const fromMap = model.vendorPrices?.[String(itemId)]
    if (typeof fromMap === 'number') {
      consider(fromMap, false)
    }
    for (const vendor of model.vendors) {
      if (vendor.itemId === itemId) {
        consider(vendor.price, false)
      }
    }
  }

  return cheapest
}

function minNullable(values: Array<number | null>): number | null {
  let result: number | null = null
  for (const value of values) {
    if (value === null) {
      continue
    }
    result = result === null ? value : Math.min(result, value)
  }
  return result
}

function craftCostKey(itemId: number, hq: boolean, quantity: number): string {
  return `${itemId}:${hq ? 'HQ' : 'NQ'}:${quantity}`
}

function craftCost(
  model: PlanModelResponse,
  itemId: number,
  hq: boolean,
  quantity: number,
  qualityOverrides: Record<number, Quality>,
  depth: number,
  stack: Set<number>,
  memo: Map<string, number>,
): number | null {
  if (depth > MAX_DEPTH || stack.has(itemId)) {
    return null
  }
  const key = craftCostKey(itemId, hq, quantity)
  const cached = memo.get(key)
  if (cached !== undefined) {
    return cached
  }

  const recipe = findRecipe(model, itemId, hq)
  if (!recipe) {
    return null
  }

  stack.add(itemId)
  const runs = Math.max(1, Math.ceil(quantity / Math.max(1, recipe.yield)))
  let total = 0

  for (const ingredient of recipe.ingredients) {
    const needed = ingredient.amount * runs
    const ingredientHq = qualityOverrides[ingredient.itemId] === 'HQ'
    const unit = estimateBuy(model, ingredient.itemId, ingredientHq)
    const buyCost = unit === null ? null : unit * needed
    const subCraft = craftCost(
      model,
      ingredient.itemId,
      ingredientHq,
      needed,
      qualityOverrides,
      depth + 1,
      stack,
      memo,
    )
    const best = minNullable([buyCost, subCraft])
    if (best === null) {
      stack.delete(itemId)
      return null
    }
    total += best
  }

  stack.delete(itemId)
  // Only concrete results are memoised: a null may depend on the cycle stack.
  memo.set(key, total)
  return total
}

/**
 * Quick recursive estimate of crafting the requested quantity. Market buys are
 * priced through {@link estimateBuy}, so they include the same approximate
 * per-unit market tax; NPC vendor buys do not. Results are memoised per call so
 * diamond-shaped recipes do not explode exponentially.
 */
export function estimateCraftCost(
  model: PlanModelResponse,
  itemId: number,
  hq: boolean,
  quantity: number,
  qualityOverrides: Record<number, Quality>,
  depth = 0,
): number | null {
  return craftCost(
    model,
    itemId,
    hq,
    quantity,
    qualityOverrides,
    depth,
    new Set(),
    new Map(),
  )
}
