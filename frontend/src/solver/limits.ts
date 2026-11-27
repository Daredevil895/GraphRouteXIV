import type { MetaLimits, RouteCost } from '../api/types'

/** Fallbacks match `application.yml` on the server (contract round 3). */
export const FALLBACK_MAX_LOTS_PER_SKU = 60
export const FALLBACK_MAX_RUNS_PER_RECIPE = 999
export const FALLBACK_MAX_VENDOR_QUANTITY = 999

export const FALLBACK_ROUTE_COST: Readonly<RouteCost> = {
  euWorld: 1,
  materiaWorld: 1,
  euBase: 1,
  materiaBase: 7,
  bothDiscount: 1,
}

export interface SolverLimits {
  maxLotsPerSku: number
  maxRunsPerRecipe: number
  maxVendorQuantity: number
  routeCost: RouteCost
}

function positiveInteger(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : fallback
}

function nonNegative(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : fallback
}

/**
 * Resolves round-3 `/meta` limits with a fallback to the constants the client
 * has always used, so an older server keeps working unchanged.
 */
export function resolveLimits(
  limits?: Partial<MetaLimits> | null,
  routeCost?: Partial<RouteCost> | null,
): SolverLimits {
  return {
    maxLotsPerSku: positiveInteger(limits?.maxLotsPerSku, FALLBACK_MAX_LOTS_PER_SKU),
    maxRunsPerRecipe: positiveInteger(
      limits?.maxRunsPerRecipe,
      FALLBACK_MAX_RUNS_PER_RECIPE,
    ),
    maxVendorQuantity: positiveInteger(
      limits?.maxVendorQuantity,
      FALLBACK_MAX_VENDOR_QUANTITY,
    ),
    routeCost: {
      euWorld: nonNegative(routeCost?.euWorld, FALLBACK_ROUTE_COST.euWorld),
      materiaWorld: nonNegative(
        routeCost?.materiaWorld,
        FALLBACK_ROUTE_COST.materiaWorld,
      ),
      euBase: nonNegative(routeCost?.euBase, FALLBACK_ROUTE_COST.euBase),
      materiaBase: nonNegative(
        routeCost?.materiaBase,
        FALLBACK_ROUTE_COST.materiaBase,
      ),
      bothDiscount: nonNegative(
        routeCost?.bothDiscount,
        FALLBACK_ROUTE_COST.bothDiscount,
      ),
    },
  }
}

export const DEFAULT_LIMITS: SolverLimits = resolveLimits()
