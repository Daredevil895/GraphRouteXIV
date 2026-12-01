import type { MetaLimits, RouteCost, TravelInfo } from '../api/types'

/** Fallbacks match `application.yml` on the server (contract round 3). */
export const FALLBACK_MAX_LOTS_PER_SKU = 60
export const FALLBACK_MAX_RUNS_PER_RECIPE = 999
export const FALLBACK_MAX_VENDOR_QUANTITY = 999

/** Legacy EU/Materia coefficients; only used when `/meta` has no `travel`. */
export const FALLBACK_ROUTE_COST: Readonly<RouteCost> = {
  euWorld: 1,
  materiaWorld: 1,
  euBase: 1,
  materiaBase: 7,
  bothDiscount: 1,
}

/**
 * Server-equivalent travel matrix (ADR 0008) for old servers and fixtures.
 * Reachability: NA same/temporary/open/blocked, EU temporary/same/open/blocked,
 * OCE same only, JP blocked/blocked/open/same.
 */
export const FALLBACK_TRAVEL: Readonly<TravelInfo> = {
  revision: 'fallback',
  physicalDataCenters: [
    { id: 'north-america', name: 'North America', logicalDataCenters: ['aether', 'crystal', 'dynamis', 'primal'] },
    { id: 'europe', name: 'Europe', logicalDataCenters: ['chaos', 'light'] },
    { id: 'oceania', name: 'Oceania', logicalDataCenters: ['materia'] },
    { id: 'japan', name: 'Japan', logicalDataCenters: ['elemental', 'gaia', 'mana', 'meteor'] },
  ],
  reachability: {
    'north-america': {
      'north-america': 'same',
      europe: 'temporary',
      oceania: 'open',
      japan: 'blocked',
    },
    europe: {
      'north-america': 'temporary',
      europe: 'same',
      oceania: 'open',
      japan: 'blocked',
    },
    oceania: {
      'north-america': 'blocked',
      europe: 'blocked',
      oceania: 'same',
      japan: 'blocked',
    },
    japan: {
      'north-america': 'blocked',
      europe: 'blocked',
      oceania: 'open',
      japan: 'same',
    },
  },
  costs: {
    world: 1,
    base: {
      'north-america': { 'north-america': 1, europe: 7, oceania: 7, japan: null },
      europe: { 'north-america': 7, europe: 1, oceania: 7, japan: null },
      oceania: { 'north-america': null, europe: null, oceania: 1, japan: null },
      japan: { 'north-america': null, europe: null, oceania: 7, japan: 1 },
    },
    multiPhysicalDiscount: 0,
  },
}

export interface SolverLimits {
  maxLotsPerSku: number
  maxRunsPerRecipe: number
  maxVendorQuantity: number
  /** Legacy coefficients, kept for old callers/tests; `travel` wins when present. */
  routeCost: RouteCost
  travel: TravelInfo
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
 * has always used, so an older server keeps working unchanged. Travel comes
 * from ADR 0008 `travel` when present, otherwise from the server-equivalent
 * fallback matrix above.
 */
export function resolveLimits(
  limits?: Partial<MetaLimits> | null,
  routeCost?: Partial<RouteCost> | null,
  travel?: TravelInfo | null,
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
    travel: travel ?? FALLBACK_TRAVEL,
  }
}

export const DEFAULT_LIMITS: SolverLimits = resolveLimits()
