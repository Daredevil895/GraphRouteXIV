import type { PlanModelRecipe, PlanModelResponse, Quality } from '../api/types'

/** Fixed manual choice for a single displayed row (target or ingredient at any level). */
export type ManualMode = 'BUY' | 'CRAFT'

/**
 * Per-row UI state: AUTO leaves the decision to the solver, while BUY/CRAFT
 * are fixed choices forwarded to the solver through the request locks map.
 */
export type ManualChoiceMode = 'AUTO' | ManualMode

/** Manual choices keyed by itemId; stale entries outside the current tree are ignored. */
export type ManualChoices = Record<number, ManualChoiceMode>

/** UI-only price basis shown in the manual panel; never sent to the server. */
export type ManualVariant = 'optimal' | 'unit'

/** Total for the selected price variant, or null when that variant has no offers. */
export function variantTotal(
  variants: { optimal: { total: number } | null; unit: { total: number } | null },
  variant: ManualVariant,
): number | null {
  return (variant === 'optimal' ? variants.optimal : variants.unit)?.total ?? null
}

/** Minimal target shape needed by the tree builder (`Target` is structurally compatible). */
export interface ManualTargetInput {
  itemId: number
  quantity: number
  lock: ManualChoiceMode
  quality: Quality
}

export interface ManualNode {
  itemId: number
  name: string
  hq: boolean
  requiredQuantity: number
  craftable: boolean
  craftUnavailableBecauseHq: boolean
  mode: ManualChoiceMode
  /** Direct ingredients; recursive at every level unless the mode is BUY or a cycle stops it. */
  children: ManualNode[]
}

function hasRecipeFor(model: PlanModelResponse, itemId: number): boolean {
  return model.recipes.some((recipe) => recipe.resultItemId === itemId)
}

function hqCapable(recipe: PlanModelRecipe): boolean {
  return recipe.canHq !== false
}

/**
 * Deterministically picks the recipe for a SKU, independent of any plan:
 * the first HQ-capable recipe when needed, otherwise the first HQ-capable
 * recipe for NQ with a fallback to the first candidate.
 */
export function findRecipe(
  model: PlanModelResponse,
  itemId: number,
  hq: boolean,
): PlanModelRecipe | undefined {
  const candidates = model.recipes.filter((recipe) => recipe.resultItemId === itemId)
  if (candidates.length === 0) {
    return undefined
  }
  if (hq) {
    return candidates.find(hqCapable)
  }
  return candidates.find(hqCapable) ?? candidates[0]
}

/**
 * Keeps only the deterministic recipe per SKU when the model offers several,
 * matching the recipe the manual tree displays (and the HQ choice when any
 * HQ-capable recipe exists). Returns the same model when nothing changes.
 */
export function stabilizeManualRecipes(model: PlanModelResponse): PlanModelResponse {
  const counts = new Map<number, number>()
  for (const recipe of model.recipes) {
    counts.set(recipe.resultItemId, (counts.get(recipe.resultItemId) ?? 0) + 1)
  }
  const chosen = new Map<number, PlanModelRecipe>()
  for (const [itemId, count] of counts) {
    if (count > 1) {
      const recipe = findRecipe(model, itemId, false)
      if (recipe) {
        chosen.set(itemId, recipe)
      }
    }
  }
  const recipes = model.recipes.filter((recipe) => {
    const kept = chosen.get(recipe.resultItemId)
    return kept === undefined || recipe === kept
  })
  return recipes.length === model.recipes.length ? model : { ...model, recipes }
}

/** True when the SKU can be produced (an HQ craft needs an HQ-capable recipe). */
export function canCraft(
  model: PlanModelResponse,
  itemId: number,
  hq: boolean,
): boolean {
  return findRecipe(model, itemId, hq) !== undefined
}

function itemName(model: PlanModelResponse, itemId: number): string {
  return model.items.find((item) => item.itemId === itemId)?.name ?? `#${itemId}`
}

function resolveTargetMode(
  lock: ManualChoiceMode,
  recipe: PlanModelRecipe | undefined,
): ManualChoiceMode {
  if (!recipe) {
    return 'BUY'
  }
  return lock
}

function resolveNestedMode(
  itemId: number,
  recipe: PlanModelRecipe | undefined,
  targetModes: ReadonlyMap<number, ManualChoiceMode>,
  manualChoices: ManualChoices,
): ManualChoiceMode {
  // Raw/gatherable materials are buy-only leaves regardless of choices.
  if (!recipe) {
    return 'BUY'
  }
  const targetMode = targetModes.get(itemId)
  if (targetMode !== undefined) {
    // The target mode was already coerced for its own SKU; this recipe exists.
    return targetMode
  }
  return manualChoices[itemId] ?? 'AUTO'
}

/**
 * Walks the full recipe tree of every target, following every ingredient
 * recursively regardless of BUY/AUTO/CRAFT modes. Cycles stop on the ancestor stack.
 */
function walkFullTree(
  model: PlanModelResponse,
  targets: readonly ManualTargetInput[],
  qualityOverrides: Record<number, Quality>,
  onNode: (itemId: number, hq: boolean) => void,
): void {
  const walk = (itemId: number, hq: boolean, ancestors: ReadonlySet<number>) => {
    onNode(itemId, hq)
    if (ancestors.has(itemId)) {
      return
    }
    const recipe = findRecipe(model, itemId, hq)
    if (!recipe) {
      return
    }
    const nextAncestors = new Set(ancestors)
    nextAncestors.add(itemId)
    for (const ingredient of recipe.ingredients) {
      const ingredientHq = qualityOverrides[ingredient.itemId] === 'HQ'
      walk(ingredient.itemId, ingredientHq, nextAncestors)
    }
  }
  for (const target of targets) {
    walk(target.itemId, target.quality === 'HQ', new Set())
  }
}

/**
 * All itemIds reachable from the targets in the full recipe tree, ignoring
 * current modes. Used to keep only choices that still belong to the tree.
 */
export function collectManualItemIds(
  model: PlanModelResponse,
  targets: readonly ManualTargetInput[],
  qualityOverrides: Record<number, Quality> = {},
): Set<number> {
  const ids = new Set<number>()
  walkFullTree(model, targets, qualityOverrides, (itemId) => ids.add(itemId))
  return ids
}

/**
 * Fixed BUY/CRAFT locks to send to the solver for the current manual state.
 * Target locks always win over manualChoices; choices are only sent for
 * non-target items reachable in the full recipe tree (even below a BUY/AUTO
 * parent). Impossible CRAFT locks (raw items, HQ without an HQ-capable recipe,
 * or any HQ occurrence without an HQ-capable recipe) are dropped.
 */
export function buildManualLocks(
  model: PlanModelResponse,
  targets: readonly ManualTargetInput[],
  qualityOverrides: Record<number, Quality>,
  manualChoices: ManualChoices = {},
): Record<number, ManualMode> {
  const locks: Record<number, ManualMode> = {}
  const targetIds = new Set(targets.map((target) => target.itemId))

  for (const target of targets) {
    if (target.lock === 'AUTO') {
      continue
    }
    const hq = target.quality === 'HQ'
    if (target.lock === 'CRAFT' && findRecipe(model, target.itemId, hq) === undefined) {
      continue
    }
    locks[target.itemId] = target.lock
  }

  const reachable = new Set<number>()
  const hqReachable = new Set<number>()
  walkFullTree(model, targets, qualityOverrides, (itemId, hq) => {
    reachable.add(itemId)
    if (hq) {
      hqReachable.add(itemId)
    }
  })

  for (const [rawId, choice] of Object.entries(manualChoices)) {
    const itemId = Number(rawId)
    if (targetIds.has(itemId)) {
      continue
    }
    if (choice !== 'BUY' && choice !== 'CRAFT') {
      continue
    }
    if (!reachable.has(itemId)) {
      continue
    }
    if (choice === 'CRAFT') {
      const craftable = findRecipe(model, itemId, false) !== undefined
      const hqUncraftable =
        hqReachable.has(itemId) && findRecipe(model, itemId, true) === undefined
      if (!craftable || hqUncraftable) {
        continue
      }
    }
    locks[itemId] = choice
  }
  return locks
}

/**
 * Builds the full recursive manual tree for every target. Targets use their
 * explicit lock (or stay AUTO); nested craftable rows follow a matching target
 * lock, then manualChoices[itemId], otherwise AUTO. Raw rows are BUY leaves.
 * Children are shown for CRAFT and AUTO rows when a recipe exists, with
 * quantities derived from the recipe yield (never from a plan). A CRAFT mode
 * on a non-craftable SKU is displayed as BUY.
 */
export function buildManualTree(
  model: PlanModelResponse,
  targets: readonly ManualTargetInput[],
  qualityOverrides: Record<number, Quality>,
  manualChoices: ManualChoices = {},
): ManualNode[] {
  const targetModes = new Map<number, ManualChoiceMode>()
  for (const target of targets) {
    const recipe = findRecipe(model, target.itemId, target.quality === 'HQ')
    targetModes.set(target.itemId, resolveTargetMode(target.lock, recipe))
  }

  const buildNode = (
    itemId: number,
    hq: boolean,
    requiredQuantity: number,
    mode: ManualChoiceMode,
    ancestors: ReadonlySet<number>,
  ): ManualNode => {
    const recipe = findRecipe(model, itemId, hq)
    const craftable = recipe !== undefined
    const craftUnavailableBecauseHq = !craftable && hq && hasRecipeFor(model, itemId)
    const children: ManualNode[] = []
    if (recipe && mode !== 'BUY' && !ancestors.has(itemId)) {
      const runs = Math.ceil(requiredQuantity / Math.max(1, recipe.yield))
      const nextAncestors = new Set(ancestors)
      nextAncestors.add(itemId)
      for (const ingredient of recipe.ingredients) {
        const childHq = qualityOverrides[ingredient.itemId] === 'HQ'
        const childRecipe = findRecipe(model, ingredient.itemId, childHq)
        const childMode = resolveNestedMode(
          ingredient.itemId,
          childRecipe,
          targetModes,
          manualChoices,
        )
        children.push(
          buildNode(
            ingredient.itemId,
            childHq,
            ingredient.amount * runs,
            childMode,
            nextAncestors,
          ),
        )
      }
    }
    return {
      itemId,
      name: itemName(model, itemId),
      hq,
      requiredQuantity,
      craftable,
      craftUnavailableBecauseHq,
      mode,
      children,
    }
  }

  return targets.map((target) => {
    const hq = target.quality === 'HQ'
    const recipe = findRecipe(model, target.itemId, hq)
    const mode = resolveTargetMode(target.lock, recipe)
    return buildNode(target.itemId, hq, target.quantity, mode, new Set())
  })
}
