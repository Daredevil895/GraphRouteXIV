import type {
  CraftStep,
  Leftover,
  PlanModelResponse,
  PlanOption,
  Purchase,
} from '../api/types'
import { filterDominated } from '../lib/pareto'
import { marketTaxFor } from '../lib/tax'
import { DEFAULT_TIME_LIMIT_SEC, defaultBudgetMs } from './budget'
import { DEFAULT_LIMITS, type SolverLimits } from './limits'
import { buildMip, skuKey, type BuiltMip } from './model'

export interface SolveProgress {
  phase: 'loading' | 'solving'
  k?: number
  total?: number
}

export interface SolveOptions {
  maxMoves?: number
  timeLimitSec?: number
  budgetMs?: number
  /** Round-3 `/meta` limits and route-cost coefficients. */
  limits?: SolverLimits
  onProgress?: (progress: SolveProgress) => void
  isCancelled?: () => boolean
}

export interface SolveOutcome {
  plans: PlanOption[]
  truncated: boolean
  cancelled: boolean
  elapsedMs: number
}

export class SolverInfeasibleError extends Error {
  readonly code = 'infeasible'

  constructor(message = 'No feasible plan') {
    super(message)
    this.name = 'SolverInfeasibleError'
  }
}

export class SolverRuntimeError extends Error {
  readonly code = 'solver'

  constructor(message: string) {
    super(message)
    this.name = 'SolverRuntimeError'
  }
}

function nameOf(mip: BuiltMip, itemId: number): string {
  return mip.itemNames.get(itemId) ?? `Item #${itemId}`
}

function worldNameOf(mip: BuiltMip, worldId: number): string {
  return mip.worldNames.get(worldId) ?? `World #${worldId}`
}

function computeRoute(mip: BuiltMip, visitedWorldIds: Set<number>): number {
  let eu = 0
  let materia = 0
  for (const worldId of visitedWorldIds) {
    if (worldId === mip.homeWorldId) {
      continue
    }
    if (mip.worldDataCenters.get(worldId) === 'materia') {
      materia += 1
    } else {
      eu += 1
    }
  }
  const anyEu = eu > 0 ? 1 : 0
  const anyMat = materia > 0 ? 1 : 0
  const both = anyEu === 1 && anyMat === 1 ? 1 : 0
  const cost = mip.routeCost
  return Math.round(
    cost.euWorld * eu +
      cost.materiaWorld * materia +
      cost.euBase * anyEu +
      cost.materiaBase * anyMat -
      cost.bothDiscount * both,
  )
}

/**
 * Exported for tests: rebuilds the user-facing plan from solver values. The
 * `totalCost` argument is the MILP objective, which already includes market tax.
 */
export function buildPlan(
  mip: BuiltMip,
  values: Float64Array,
  totalCost: number,
  provenOptimal: boolean,
): PlanOption {
  const purchases: Purchase[] = []
  const bought = new Map<number, number>()
  const visitedWorldIds = new Set<number>([mip.homeWorldId])

  for (const ref of mip.lots) {
    if (values[ref.column] <= 0.5) {
      continue
    }
    const { lot } = ref
    const lineTotal = lot.pricePerUnit * lot.quantity
    const tax = marketTaxFor(lineTotal, mip.marketTaxPercent)
    purchases.push({
      worldId: lot.worldId,
      world: worldNameOf(mip, lot.worldId),
      itemId: lot.itemId,
      itemName: nameOf(mip, lot.itemId),
      quantity: lot.quantity,
      unitPrice: lot.pricePerUnit,
      lineTotal,
      tax,
      totalWithTax: lineTotal + tax,
      hq: lot.hq,
      vendor: null,
    })
    const key = skuKey(lot.itemId, lot.hq)
    bought.set(key, (bought.get(key) ?? 0) + lot.quantity)
    visitedWorldIds.add(lot.worldId)
  }

  for (const ref of mip.vendors) {
    const quantity = Math.max(0, Math.round(values[ref.column]))
    if (quantity === 0) {
      continue
    }
    const lineTotal = ref.price * quantity
    purchases.push({
      worldId: 0,
      world: 'NPC vendor',
      itemId: ref.itemId,
      itemName: nameOf(mip, ref.itemId),
      quantity,
      unitPrice: ref.price,
      lineTotal,
      // NPC vendors do not charge market tax.
      tax: 0,
      totalWithTax: lineTotal,
      hq: false,
      vendor: ref.vendor,
    })
    const key = skuKey(ref.itemId, false)
    bought.set(key, (bought.get(key) ?? 0) + quantity)
  }

  purchases.sort((left, right) => {
    if (left.world !== right.world) {
      return left.world < right.world ? -1 : 1
    }
    if (left.itemName !== right.itemName) {
      return left.itemName < right.itemName ? -1 : 1
    }
    if (left.hq !== right.hq) {
      return left.hq ? 1 : -1
    }
    return left.itemId - right.itemId
  })

  const crafts: CraftStep[] = []
  const produced = new Map<number, number>()
  const consumed = new Map<number, number>()
  for (const ref of mip.recipes) {
    const runs = Math.max(0, Math.round(values[ref.column]))
    if (runs === 0) {
      continue
    }
    const { recipe, hq } = ref
    crafts.push({
      itemId: recipe.resultItemId,
      itemName: nameOf(mip, recipe.resultItemId),
      recipeId: recipe.id,
      hq,
      runs,
      yield: recipe.yield,
      produced: runs * recipe.yield,
      ingredients: recipe.ingredients.map((ingredient) => ({
        itemId: ingredient.itemId,
        itemName: nameOf(mip, ingredient.itemId),
        amount: ingredient.amount,
      })),
    })
    const resultKey = skuKey(recipe.resultItemId, hq)
    produced.set(resultKey, (produced.get(resultKey) ?? 0) + runs * recipe.yield)
    for (const ingredient of recipe.ingredients) {
      const quality = mip.ingredientQuality.get(ingredient.itemId) ?? false
      const key = skuKey(ingredient.itemId, quality)
      consumed.set(key, (consumed.get(key) ?? 0) + runs * ingredient.amount)
    }
  }

  crafts.sort((left, right) => {
    if (left.itemName !== right.itemName) {
      return left.itemName < right.itemName ? -1 : 1
    }
    if (left.hq !== right.hq) {
      return left.hq ? 1 : -1
    }
    return left.recipeId - right.recipeId
  })

  const leftovers: Leftover[] = []
  for (const sku of mip.skus) {
    const left =
      (bought.get(sku.key) ?? 0) +
      (produced.get(sku.key) ?? 0) -
      (consumed.get(sku.key) ?? 0) -
      (mip.demand.get(sku.key) ?? 0)
    if (left > 0) {
      leftovers.push({
        itemId: sku.itemId,
        itemName: nameOf(mip, sku.itemId),
        quantity: left,
        hq: sku.hq,
      })
    }
  }

  const worlds = [...visitedWorldIds]
    .sort((left, right) => {
      if (left === mip.homeWorldId) {
        return -1
      }
      if (right === mip.homeWorldId) {
        return 1
      }
      return left - right
    })
    .map((worldId) => worldNameOf(mip, worldId))

  return {
    moves: computeRoute(mip, visitedWorldIds),
    totalCost,
    purchases,
    crafts,
    leftovers,
    worlds,
    provenOptimal,
  }
}

export async function solvePareto(
  model: PlanModelResponse,
  options: SolveOptions = {},
): Promise<SolveOutcome> {
  const maxMoves = Math.max(0, Math.min(30, options.maxMoves ?? model.maxMoves ?? 8))
  const timeLimitSec = options.timeLimitSec ?? DEFAULT_TIME_LIMIT_SEC
  const budgetMs = options.budgetMs ?? defaultBudgetMs(maxMoves)
  const total = maxMoves + 1
  const startedAt = performance.now()
  let cancelled = false

  options.onProgress?.({ phase: 'loading' })

  const { HiGHS } = await import('@bubblyworld/highs-ts')
  const highs = await HiGHS.create({ console: { log: null, error: null } })

  try {
    highs.setParam('time_limit', timeLimitSec)
    highs.setParam('mip_rel_gap', 0)
    highs.setParam('output_flag', false)

    const mip = buildMip(model, maxMoves, options.limits ?? DEFAULT_LIMITS)
    const plans: PlanOption[] = []
    let bestCost = Number.POSITIVE_INFINITY
    let truncated = false

    for (let k = 0; k <= maxMoves; k += 1) {
      if (options.isCancelled?.()) {
        cancelled = true
        break
      }
      if (performance.now() - startedAt > budgetMs) {
        truncated = k <= maxMoves
        break
      }

      mip.raw.rowUpper[mip.routeRow] = k
      highs.setParam('time_limit', timeLimitSec)
      highs.passModel(mip.raw)

      const result = await highs.solve()

      options.onProgress?.({ phase: 'solving', k: k + 1, total })

      if (statusHasSolution(result.status)) {
        // `timelimit` (and any other non-optimal status) means the point may be
        // a valid feasible plan but not proven optimal. Keep it if it improves
        // the price, but expose `truncated` so the UI shows "partial solve".
        if (result.status !== 'optimal') {
          truncated = true
        }
        const values = highs.getSolutionValues()
        // HiGHS can report `timelimit` with an empty/all-zero point and an
        // infinite objective when it gives up before finding any incumbent.
        // That is not a plan: accepting it would set `bestCost` to 0 and
        // discard every real plan that follows.
        if (values.length === mip.raw.numCol) {
          const totalCost = Math.round(
            typeof result.objective === 'number' && Number.isFinite(result.objective)
              ? result.objective
              : objectiveFromValues(mip, values),
          )

          if (isUsableSolution(values, totalCost) && totalCost < bestCost) {
            plans.push(buildPlan(mip, values, totalCost, result.status === 'optimal'))
            bestCost = totalCost
          }
        }
      }
    }

    if (cancelled) {
      return {
        plans: filterDominated(plans),
        truncated,
        cancelled: true,
        elapsedMs: Math.round(performance.now() - startedAt),
      }
    }

    if (plans.length === 0) {
      if (truncated) {
        throw new SolverRuntimeError('Solver time budget exceeded before finding a plan')
      }
      throw new SolverInfeasibleError(
        `No feasible plan within ${maxMoves} moves`,
      )
    }

    return {
      plans: filterDominated(plans),
      truncated,
      cancelled: false,
      elapsedMs: Math.round(performance.now() - startedAt),
    }
  } finally {
    highs.free()
  }
}

function statusHasSolution(status: string): boolean {
  return (
    status === 'optimal' ||
    status === 'feasible' ||
    status === 'timelimit' ||
    status === 'objectivebound' ||
    status === 'solutionlimit'
  )
}

/**
 * Exported for tests: guards against accepting an empty solver point.
 *
 * HiGHS may return `status = 'timelimit'` with an all-zero vector and a
 * non-finite objective when it gives up before finding an incumbent. Such a
 * point must never become a plan (it would set `bestCost` to 0). A genuine
 * feasible-but-not-proven-optimal point has at least one nonzero column and a
 * finite, positive cost, so it is still accepted.
 */
export function isUsableSolution(values: Float64Array, cost: number): boolean {
  if (values.length === 0) {
    return false
  }
  if (!Number.isFinite(cost) || cost <= 0) {
    return false
  }
  for (let column = 0; column < values.length; column += 1) {
    if (values[column] > 0.5) {
      return true
    }
  }
  return false
}

function objectiveFromValues(mip: BuiltMip, values: Float64Array): number {
  let objective = 0
  for (let column = 0; column < mip.raw.numCol; column += 1) {
    objective += mip.raw.colCost[column] * values[column]
  }
  return objective
}
