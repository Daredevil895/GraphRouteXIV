import type {
  PlanModelRecipe,
  PlanModelResponse,
  PlanOption,
  Quality,
} from '../api/types'

/** Manual choice for a single displayed node (target or direct subcraft). */
export type ManualMode = 'BUY' | 'CRAFT'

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

export interface ManualSeed {
  targetLocks: Record<number, ManualMode>
  choices: Record<number, ManualMode>
}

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
  plan?: PlanOption | null,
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

function itemName(
  model: PlanModelResponse,
  plan: PlanOption | null | undefined,
  itemId: number,
): string {
  const fromModel = model.items.find((item) => item.itemId === itemId)?.name
  if (fromModel) {
    return fromModel
  }
  const craft = plan?.crafts.find((entry) => entry.itemId === itemId)
  if (craft) {
    return craft.itemName
  }
  const purchase = plan?.purchases.find((entry) => entry.itemId === itemId)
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
  plan: PlanOption | null | undefined,
  target: ManualTargetInput,
  recipe: PlanModelRecipe | undefined,
): ManualMode {
  if (!recipe) {
    return 'BUY'
  }
  if (target.lock !== 'AUTO') {
    return target.lock
  }
  return plan ? planFallbackMode(plan, target.itemId) : 'CRAFT'
}

/**
 * ItemIds that belong to the level-1/2 manual tree: every target plus the
 * direct ingredients of targets that are actually crafted.
 */
export function collectManualItemIds(
  model: PlanModelResponse,
  plan: PlanOption | null | undefined,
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
    // Every direct ingredient is allowed, even when a pruned plan model no
    // longer carries a recipe for it; otherwise a BUY lock would be dropped.
    for (const ingredient of recipe.ingredients) {
      ids.add(ingredient.itemId)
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
  plan: PlanOption | null | undefined,
  targets: readonly ManualTargetInput[],
  qualityOverrides: Record<number, Quality>,
  manualChoices: Record<number, ManualMode> = {},
): ManualNode[] {
  // A target's lock also wins when the same item appears as an ingredient of
  // another target; otherwise the nested row could show a contradicting mode.
  const targetModes = new Map<number, ManualMode>()
  for (const target of targets) {
    const recipe = findRecipe(model, target.itemId, target.quality === 'HQ', plan)
    targetModes.set(target.itemId, targetModeFor(plan, target, recipe))
  }

  return targets.map((target) => {
    const hq = target.quality === 'HQ'
    const recipe = findRecipe(model, target.itemId, hq, plan)
    const craftable = recipe !== undefined
    const craftUnavailableBecauseHq = !craftable && hq && hasRecipeFor(model, target.itemId)

    const craftUsed = plan?.crafts.find(
      (craft) => craft.itemId === target.itemId && craft.hq === hq,
    )
    const parentRuns = craftUsed
      ? craftUsed.runs
      : recipe
        ? Math.max(1, Math.ceil(target.quantity / Math.max(1, recipe.yield)))
        : 1

    const targetMode = targetModes.get(target.itemId) ?? targetModeFor(plan, target, recipe)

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
        // A nested item that is a target follows that target's lock.
        const subMode: ManualMode =
          targetModes.get(ingredient.itemId) ??
          (subCraftable
            ? (manualChoices[ingredient.itemId] ??
              (plan ? planFallbackMode(plan, ingredient.itemId) : 'BUY'))
            : 'BUY')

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
