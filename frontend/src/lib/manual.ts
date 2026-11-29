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
  /** Every direct ingredient; level 3+ is intentionally never built. */
  children: ManualNode[]
}

export interface ManualComparison {
  buy: number | null
  craft: number | null
  error?: string
}

/** Exact comparisons keyed by node, pinned to the inputs they were solved for. */
export interface ManualComparisonState {
  signature: string | null
  map: Record<string, ManualComparison>
}

/**
 * Stores a freshly solved comparison under its own input signature. A different
 * signature starts a new map (the previous values describe other inputs, so
 * they must not leak into it); the same signature merges. The render-time
 * signature check still hides results whose inputs changed mid-solve.
 */
export function storeComparison(
  current: ManualComparisonState,
  signature: string,
  key: string,
  result: ManualComparison,
): ManualComparisonState {
  if (current.signature === signature) {
    return { signature, map: { ...current.map, [key]: result } }
  }
  return { signature, map: { [key]: result } }
}

/** Price estimate for the required quantity in the selected Pareto plan worlds. */
export interface BuyEstimate {
  /** Total cost for the required quantity, or null when supply is insufficient. */
  total: number | null
  /** Average price per unit (total / required quantity). */
  unit: number | null
  /** True when some lots had to be taken outside the plan's worlds. */
  outsideWorlds: boolean
  /** World names actually used for the estimate. */
  worlds: string[]
}

/** Context that pins quick estimates to the selected plan's worlds. */
export interface ManualBuyContext {
  plan: PlanOption
  homeWorldName: string | null
  includeVendors: boolean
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
 * Builds the level-1/2 manual tree: every target plus every direct ingredient
 * of a crafted target's recipe. Raw/gatherable ingredients show up as buy-only
 * leaves. Level 3+ never becomes a node — the solver decides it.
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
        const subHq = qualityOverrides[ingredient.itemId] === 'HQ'
        const subRecipe = findRecipe(model, ingredient.itemId, subHq, plan)
        const subCraftable = subRecipe !== undefined
        const subHqUnavailable =
          !subCraftable && subHq && hasRecipeFor(model, ingredient.itemId)

        // Raw/gatherable materials have no recipe, so they are buy/gather-only.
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
 * Merges a plan seed into the current manual state without clobbering explicit
 * user intent: only targets still on `AUTO` receive the seeded lock, and the
 * seeded subcraft choices never override an existing manual choice.
 */
export function applyManualSeed<T extends ManualTargetInput>(
  targets: readonly T[],
  manualChoices: Record<number, ManualMode>,
  seed: ManualSeed,
): { targets: T[]; manualChoices: Record<number, ManualMode> } {
  const seededTargets = targets.map((target): T => {
    if (target.lock !== 'AUTO') {
      return target
    }
    const lock = seed.targetLocks[target.itemId]
    return lock ? { ...target, lock } : target
  })
  return {
    targets: seededTargets,
    manualChoices: { ...seed.choices, ...manualChoices },
  }
}

/** A finite price; zero is allowed, negatives and NaN/Infinity are not. */
function usablePrice(price: number): boolean {
  return Number.isFinite(price) && price >= 0
}

/** Whole, non-negative market-lot units. Malformed quantities supply nothing. */
function lotQuantity(quantity: number): number {
  if (!Number.isFinite(quantity)) {
    return 0
  }
  return Math.max(0, Math.floor(quantity))
}

/** Positive whole units to buy; malformed or non-positive input demands one. */
function requiredUnits(quantity: number): number {
  if (!Number.isFinite(quantity)) {
    return 1
  }
  return Math.max(1, Math.ceil(quantity))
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
    if (!usablePrice(price)) {
      return
    }
    const effective = taxed ? price + marketTaxFor(price, marketTaxPercent) : price
    cheapest = cheapest === null ? effective : Math.min(cheapest, effective)
  }

  for (const lot of model.lots) {
    if (lot.itemId === itemId && lot.hq === hq && lotQuantity(lot.quantity) > 0) {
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

/** Cheapest NPC vendor price for an NQ item, or null. Vendors are untaxed. */
function cheapestVendorPrice(model: PlanModelResponse, itemId: number): number | null {
  let cheapest: number | null = null
  const consider = (price: number) => {
    if (!usablePrice(price)) {
      return
    }
    cheapest = cheapest === null ? price : Math.min(cheapest, price)
  }
  const fromMap = model.vendorPrices?.[String(itemId)]
  if (typeof fromMap === 'number') {
    consider(fromMap)
  }
  for (const vendor of model.vendors) {
    if (vendor.itemId === itemId) {
      consider(vendor.price)
    }
  }
  return cheapest
}

function planWorldIds(
  model: PlanModelResponse,
  plan: PlanOption,
  homeWorldName: string | null,
): Set<number> {
  const names = new Set<string>(plan.worlds ?? [])
  if (homeWorldName) {
    names.add(homeWorldName)
  }
  const ids = new Set<number>()
  for (const world of model.worlds) {
    if (names.has(world.name)) {
      ids.add(world.id)
    }
  }
  // A plan with no resolvable visited worlds is a home-world-only plan.
  if (ids.size === 0) {
    const home = model.worlds.find((world) => world.id === model.homeWorldId)
    if (home) {
      ids.add(home.id)
    }
  }
  return ids
}

/** One whole market lot, priced for a line including the market tax. */
interface LotTake {
  worldId: number
  quantity: number
  cost: number
  unit: number
}

/**
 * Usable lots for a SKU, priced per whole line (the solver cannot split a lot)
 * and ordered by effective unit price. Ties fall back to line cost, world and
 * size so the selection is deterministic for a given model.
 */
function planLotTakes(
  model: PlanModelResponse,
  itemId: number,
  hq: boolean,
  percent: number,
): LotTake[] {
  const takes: LotTake[] = []
  for (const lot of model.lots) {
    if (lot.itemId !== itemId || lot.hq !== hq) {
      continue
    }
    const quantity = lotQuantity(lot.quantity)
    if (quantity <= 0 || !usablePrice(lot.pricePerUnit)) {
      continue
    }
    const lineTotal = lot.pricePerUnit * quantity
    if (!Number.isFinite(lineTotal) || lineTotal < 0) {
      continue
    }
    const cost = lineTotal + marketTaxFor(lineTotal, percent)
    if (!Number.isFinite(cost) || cost < 0) {
      continue
    }
    takes.push({ worldId: lot.worldId, quantity, cost, unit: cost / quantity })
  }
  takes.sort(
    (left, right) =>
      left.unit - right.unit ||
      left.cost - right.cost ||
      left.worldId - right.worldId ||
      right.quantity - left.quantity,
  )
  return takes
}

/**
 * Cost of buying the required quantity using the selected plan's worlds first.
 * Whole market lots are taken (the solver cannot split a lot), so the total can
 * exceed `unitPrice * quantity`. If the plan's worlds cannot cover the quantity,
 * lots from other worlds are used and `outsideWorlds` is set. NPC vendors are an
 * unlimited, untaxed fallback for NQ when enabled. When nothing can cover the
 * quantity the total is `null`; `worlds` still reports the worlds that were used
 * before the estimate failed.
 */
export function estimateBuyForPlan(
  model: PlanModelResponse,
  itemId: number,
  hq: boolean,
  quantity: number,
  context: ManualBuyContext,
): BuyEstimate {
  const needed = requiredUnits(quantity)
  const percent = resolveMarketTaxPercent(model.marketTaxPercent)
  const worldIds = planWorldIds(model, context.plan, context.homeWorldName)
  const worldNames = new Map(model.worlds.map((world) => [world.id, world.name]))
  const lots = planLotTakes(model, itemId, hq, percent)

  const chosen: LotTake[] = []
  let remaining = needed
  let outsideWorlds = false

  const take = (entries: readonly LotTake[], outside: boolean) => {
    for (const entry of entries) {
      if (remaining <= 0) {
        return
      }
      chosen.push(entry)
      remaining = Math.max(0, remaining - entry.quantity)
      if (outside) {
        outsideWorlds = true
      }
    }
  }

  // Plan worlds (and the home world) win even when another world is cheaper.
  take(
    lots.filter((entry) => worldIds.has(entry.worldId)),
    false,
  )
  if (remaining > 0) {
    take(
      lots.filter((entry) => !worldIds.has(entry.worldId)),
      true,
    )
  }

  let total = chosen.reduce((sum, entry) => sum + entry.cost, 0)
  let vendorUsed = false
  if (remaining > 0 && context.includeVendors && !hq) {
    const vendor = cheapestVendorPrice(model, itemId)
    if (vendor !== null) {
      total += vendor * remaining
      remaining = 0
      vendorUsed = true
    }
  }

  const usedWorlds = [
    ...new Set(
      chosen.map((entry) => worldNames.get(entry.worldId) ?? String(entry.worldId)),
    ),
  ]
  if (vendorUsed) {
    usedWorlds.push('NPC')
  }

  if (remaining > 0 || !Number.isFinite(total) || total < 0) {
    return { total: null, unit: null, outsideWorlds, worlds: usedWorlds }
  }

  return {
    total,
    unit: total / needed,
    outsideWorlds,
    worlds: usedWorlds,
  }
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

interface CraftCostResult {
  cost: number | null
  /** True when a cycle or depth guard truncated a branch. */
  cut: boolean
}

function craftCost(
  model: PlanModelResponse,
  itemId: number,
  hq: boolean,
  quantity: number,
  qualityOverrides: Record<number, Quality>,
  depth: number,
  stack: Set<string>,
  memo: Map<string, number | null>,
  buyContext?: ManualBuyContext,
): CraftCostResult {
  if (depth > MAX_DEPTH) {
    return { cost: null, cut: true }
  }

  const nodeKey = `${itemId}:${hq ? 'HQ' : 'NQ'}`
  if (stack.has(nodeKey)) {
    return { cost: null, cut: true }
  }

  const needed = requiredUnits(quantity)
  const key = craftCostKey(itemId, hq, needed)
  if (memo.has(key)) {
    return { cost: memo.get(key) ?? null, cut: false }
  }

  // The plan pins recipe selection too, so the estimate follows the same plan.
  const recipe = findRecipe(model, itemId, hq, buyContext?.plan)
  if (!recipe) {
    return { cost: null, cut: false }
  }

  stack.add(nodeKey)
  const runs = Math.max(1, Math.ceil(needed / Math.max(1, recipe.yield)))
  let total = 0
  let cut = false

  for (const ingredient of recipe.ingredients) {
    const amount = requiredUnits(ingredient.amount)
    const ingredientNeeded = amount * runs
    const ingredientHq = qualityOverrides[ingredient.itemId] === 'HQ'

    let buyCost: number | null
    if (buyContext) {
      buyCost = estimateBuyForPlan(
        model,
        ingredient.itemId,
        ingredientHq,
        ingredientNeeded,
        buyContext,
      ).total
    } else {
      const unit = estimateBuy(model, ingredient.itemId, ingredientHq)
      buyCost = unit === null ? null : unit * ingredientNeeded
    }

    const subCraft = craftCost(
      model,
      ingredient.itemId,
      ingredientHq,
      ingredientNeeded,
      qualityOverrides,
      depth + 1,
      stack,
      memo,
      buyContext,
    )
    cut = cut || subCraft.cut

    const best = minNullable([buyCost, subCraft.cost])
    if (best === null) {
      stack.delete(nodeKey)
      return { cost: null, cut }
    }
    total += best
  }

  stack.delete(nodeKey)

  if (!Number.isFinite(total) || total < 0) {
    return { cost: null, cut }
  }

  // A cut branch makes the value path-dependent (it depended on the cycle
  // stack or depth limit), so only clean results may be reused.
  if (!cut) {
    memo.set(key, total)
  }
  return { cost: total, cut }
}

/**
 * Quick recursive estimate of crafting the requested quantity. Without a
 * `buyContext`, market buys are priced through {@link estimateBuy} (cheapest
 * unit price plus the approximate per-unit market tax) and NPC vendor buys stay
 * untaxed. With a `buyContext`, every ingredient is instead priced through
 * {@link estimateBuyForPlan}, so the whole tree follows the selected plan's
 * worlds and whole-lot rules. Results are memoised per call so diamond-shaped
 * recipes do not explode exponentially; cycle and depth guards are preserved.
 */
export function estimateCraftCost(
  model: PlanModelResponse,
  itemId: number,
  hq: boolean,
  quantity: number,
  qualityOverrides: Record<number, Quality>,
  buyContext?: ManualBuyContext,
): number | null {
  return craftCost(
    model,
    itemId,
    hq,
    quantity,
    qualityOverrides,
    0,
    new Set(),
    new Map(),
    buyContext,
  ).cost
}
