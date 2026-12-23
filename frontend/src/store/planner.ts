import { create } from 'zustand'
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware'

import { ApiError, fetchMeta, fetchPlanModel } from '../api/client'
import type {
  CraftStrategy,
  ItemSummary,
  LockMode as ApiLockMode,
  MetaResponse,
  PlanModelItem,
  PlanModelResponse,
  PlanOption,
  PlanRequest,
  Quality,
  UnavailableItem,
} from '../api/types'
import {
  applyManualSeed,
  collectManualItemIds,
  findRecipe,
  seedManualChoices,
  type ManualMode,
  type ManualSeed,
  type ManualVariant,
} from '../lib/manual'
import { getHomeWorlds } from '../lib/worlds'
import {
  cancelWorkerSolve,
  solveInWorker,
  SolverCancelledError,
  SolverFailureError,
} from '../solver/client'
import { DEFAULT_TIME_LIMIT_SEC, defaultBudgetMs } from '../solver/budget'
import { resolveLimits } from '../solver/limits'
import type { SolveProgress } from '../solver/solve'

export const FALLBACK_MAX_TARGETS = 40
export const FALLBACK_MAX_MOVES = 30
export const DEFAULT_HOME_WORLD_ID = 39

export type LockMode = 'AUTO' | ApiLockMode

/**
 * UI-only strategy. `MANUAL` is never sent to the server: the request uses
 * `AUTO` plus the manual choices expressed through the `locks` map.
 */
export type UiCraftStrategy = CraftStrategy | 'MANUAL'

export interface Target {
  itemId: number
  name: string
  iconUrl: string
  quantity: number
  lock: LockMode
  quality: Quality
  canBeHq: boolean
}

export type AppErrorKind =
  | 'badRequest'
  | 'notFound'
  | 'infeasible'
  | 'itemsUnavailable'
  | 'busy'
  | 'prices'
  | 'server'
  | 'network'
  | 'solver'
  | 'unknown'

export interface AppError {
  kind: AppErrorKind
  status: number
  detail?: string
  maxMoves?: number
  items?: UnavailableItem[]
  canCraftFallback?: boolean
  retryAfterSec?: number
}

export interface ItemsUnavailableState {
  items: UnavailableItem[]
  canCraftFallback: boolean
}

type Status = 'idle' | 'loading' | 'success' | 'error'

interface CachedResult {
  key: string
  pricesAsOf: string
  marketDataAsOf: string | null
  computedAt: number
  plans: PlanOption[]
  warnings: string[]
  strategy: UiCraftStrategy
  solverTruncated: boolean
}

interface PlannerState {
  meta: MetaResponse | null
  metaLoading: boolean
  metaError: boolean

  targets: Target[]
  homeWorldId: number
  maxMoves: number
  includeVendors: boolean
  craftStrategy: UiCraftStrategy
  qualityOverrides: Record<number, Quality>
  materialOptions: PlanModelItem[]
  /** Last fetched `/plans/model`; lets the manual panel read recipes and prices. */
  model: PlanModelResponse | null
  /**
   * Unlocked `/plans/model` used only by the manual panel's quick estimates.
   * Fetching it with `locks: {}` keeps buy prices even for CRAFT-locked nodes.
   */
  pricingModel: PlanModelResponse | null
  manualChoices: Record<number, ManualMode>
  /** UI-only price basis for MANUAL; never sent to the server. */
  manualVariant: ManualVariant

  status: Status
  isRefreshing: boolean
  dirty: boolean
  /** True while the shown result was hydrated from localStorage. */
  restored: boolean
  error: AppError | null
  solverProgress: SolveProgress | null

  plans: PlanOption[]
  pricesAsOf: string | null
  marketDataAsOf: string | null
  computedAt: number | null
  stale: boolean
  warnings: string[]
  selectedPlan: number
  resultStrategy: UiCraftStrategy | null
  /** The last solve hit its time limit, so the plans are not exhaustive. */
  solverTruncated: boolean
  itemsUnavailable: ItemsUnavailableState | null
  /** Purchased-row checklist keys (stable indices into the selected plan). */
  bought: string[]

  loadMeta: () => Promise<void>
  addTarget: (item: ItemSummary) => void
  removeTarget: (itemId: number) => void
  setQuantity: (itemId: number, quantity: number) => void
  setLock: (itemId: number, lock: LockMode) => void
  setTargetQuality: (itemId: number, quality: Quality) => void
  setHomeWorld: (worldId: number) => void
  setMaxMoves: (moves: number) => void
  setIncludeVendors: (include: boolean) => void
  setCraftStrategy: (strategy: UiCraftStrategy) => void
  setQualityOverride: (itemId: number, hq: boolean) => void
  clearQualityOverrides: () => void
  setManualChoice: (itemId: number, mode: ManualMode) => void
  clearManualChoices: () => void
  setManualVariant: (variant: ManualVariant) => void
  dismissItemsUnavailable: () => void
  toggleBought: (key: string) => void
  clearBought: () => void
  selectPlan: (index: number) => void
  cancelSolve: () => void
  calculate: (options?: {
    refresh?: boolean
    allowCraftFallback?: boolean
  }) => Promise<void>
}

// Module-level cache survives component unmounts, but not a page reload.
let cachedResult: CachedResult | null = null
/** In-flight `/plans/model` fetch; Cancel aborts it before the worker starts. */
let modelAbortController: AbortController | null = null

function requestKey(body: PlanRequest): string {
  const locks = Object.fromEntries(
    Object.entries(body.locks ?? {}).sort(([left], [right]) => Number(left) - Number(right)),
  )
  const qualityOverrides = Object.fromEntries(
    Object.entries(body.qualityOverrides ?? {}).sort(([left], [right]) => Number(left) - Number(right)),
  )
  return JSON.stringify({
    homeWorldId: body.homeWorldId,
    targets: [...body.targets]
      .sort((left, right) => left.itemId - right.itemId || (left.quality ?? 'NQ').localeCompare(right.quality ?? 'NQ'))
      .map((target) => ({
        itemId: target.itemId,
        quantity: target.quantity,
        quality: target.quality ?? 'NQ',
      })),
    maxMoves: body.maxMoves,
    includeVendors: body.includeVendors,
    locks,
    craftStrategy: body.craftStrategy ?? 'AUTO',
    allowCraftFallback: body.allowCraftFallback ?? false,
    qualityOverrides,
  })
}

export interface PlanRequestInput {
  homeWorldId: number
  targets: readonly Target[]
  maxMoves: number
  includeVendors: boolean
  craftStrategy: UiCraftStrategy
  manualChoices: Record<number, ManualMode>
  qualityOverrides: Record<number, Quality>
  /** Used to drop stale choices for items outside the current manual tree. */
  model?: PlanModelResponse | null
  plan?: PlanOption | null
  refresh?: boolean
  allowCraftFallback?: boolean
}

/**
 * Builds the server request. The server has no MANUAL enum: it receives AUTO
 * plus the manual choices merged into the existing `locks` map.
 */
export function buildPlanRequest(input: PlanRequestInput): PlanRequest {
  const locks: Record<string, ApiLockMode> = {}
  for (const target of input.targets) {
    if (target.lock !== 'AUTO') {
      locks[String(target.itemId)] = target.lock
    }
  }

  if (input.craftStrategy === 'MANUAL') {
    const targetIds = new Set(input.targets.map((target) => target.itemId))
    // Only merge choices that still belong to the displayed tree; otherwise a
    // removed or now-bought target would leak its old subcraft locks.
    const allowed = input.model
      ? collectManualItemIds(input.model, input.plan ?? null, input.targets)
      : targetIds
    for (const [itemId, mode] of Object.entries(input.manualChoices)) {
      const id = Number(itemId)
      if (targetIds.has(id) || !allowed.has(id)) {
        continue
      }
      locks[itemId] = mode
    }
  }

  return {
    homeWorldId: input.homeWorldId,
    targets: input.targets.map((target) => ({
      itemId: target.itemId,
      quantity: target.quantity,
      quality: target.quality,
    })),
    maxMoves: input.maxMoves,
    includeVendors: input.includeVendors,
    locks,
    refresh: input.refresh ?? false,
    craftStrategy: input.craftStrategy === 'MANUAL' ? 'AUTO' : input.craftStrategy,
    allowCraftFallback: input.allowCraftFallback ?? false,
    qualityOverrides: input.qualityOverrides,
  }
}

export interface PricingRequestInput {
  homeWorldId: number
  targets: readonly Target[]
  maxMoves: number
  includeVendors: boolean
  qualityOverrides: Record<number, Quality>
}

/**
 * Unlocked request for the manual panel's prices. It deliberately sends no
 * locks, so the server returns market lots for CRAFT-locked nodes too.
 */
export function buildPricingRequest(input: PricingRequestInput): PlanRequest {
  return {
    homeWorldId: input.homeWorldId,
    targets: input.targets.map((target) => ({
      itemId: target.itemId,
      quantity: target.quantity,
      quality: target.quality,
    })),
    maxMoves: input.maxMoves,
    includeVendors: input.includeVendors,
    locks: {},
    refresh: false,
    craftStrategy: 'AUTO',
    allowCraftFallback: false,
    qualityOverrides: input.qualityOverrides,
  }
}

function mapError(error: unknown, requestedMoves: number): AppError {
  if (error instanceof SolverFailureError) {
    if (error.code === 'infeasible') {
      return {
        kind: 'infeasible',
        status: 422,
        detail: error.message,
        maxMoves: requestedMoves,
      }
    }
    return { kind: 'solver', status: 0, detail: error.message }
  }
  if (error instanceof ApiError) {
    if (error.status === 0) {
      return { kind: 'network', status: 0 }
    }
    if (error.code === 'items_unavailable' || (error.status === 422 && error.items?.length)) {
      return {
        kind: 'itemsUnavailable',
        status: error.status,
        detail: error.detail,
        items: error.items ?? [],
        canCraftFallback: error.canCraftFallback ?? false,
      }
    }
    if (error.status === 422) {
      return {
        kind: 'infeasible',
        status: error.status,
        detail: error.detail,
        maxMoves: requestedMoves,
      }
    }
    if (error.status === 429 || error.status === 503) {
      return {
        kind: 'busy',
        status: error.status,
        detail: error.detail,
        retryAfterSec: error.retryAfterSec,
      }
    }
    if (error.status === 404) {
      return { kind: 'notFound', status: error.status, detail: error.detail }
    }
    if (error.status === 502) {
      return { kind: 'prices', status: error.status, detail: error.detail }
    }
    if (error.status >= 500) {
      return { kind: 'server', status: error.status, detail: error.detail }
    }
    return { kind: 'badRequest', status: error.status, detail: error.detail }
  }
  return { kind: 'unknown', status: 0 }
}

function clampQuantity(quantity: number): number {
  if (!Number.isFinite(quantity)) {
    return 1
  }
  return Math.min(999, Math.max(1, Math.round(quantity)))
}

function materialsFromModel(model: PlanModelResponse): PlanModelItem[] {
  const ingredientIds = new Set<number>()
  for (const recipe of model.recipes) {
    for (const ingredient of recipe.ingredients) {
      ingredientIds.add(ingredient.itemId)
    }
  }
  return model.items
    .filter((item) => item.canBeHq && ingredientIds.has(item.itemId))
    .sort((left, right) => left.name.localeCompare(right.name))
}

function materialState(
  model: PlanModelResponse,
  current: Record<number, Quality>,
): { materialOptions: PlanModelItem[]; qualityOverrides: Record<number, Quality> } {
  const materialOptions = materialsFromModel(model)
  const materialIds = new Set(materialOptions.map((item) => item.itemId))
  const qualityOverrides = Object.fromEntries(
    Object.entries(current).filter(
      ([itemId, quality]) => quality === 'HQ' && materialIds.has(Number(itemId)),
    ),
  ) as Record<number, Quality>
  return { materialOptions, qualityOverrides }
}

/**
 * Pre-plan defaults for MANUAL: AUTO targets with a recipe start as CRAFT, and
 * their craftable direct ingredients start as BUY, matching the tree defaults.
 */
function defaultManualSeed(
  model: PlanModelResponse,
  targets: readonly Target[],
  qualityOverrides: Record<number, Quality>,
): ManualSeed {
  const targetIds = new Set(targets.map((target) => target.itemId))
  const targetLocks: Record<number, ManualMode> = {}
  const choices: Record<number, ManualMode> = {}
  for (const target of targets) {
    const recipe = findRecipe(model, target.itemId, target.quality === 'HQ')
    if (!recipe) {
      continue
    }
    if (target.lock === 'AUTO') {
      targetLocks[target.itemId] = 'CRAFT'
    }
    if (target.lock === 'BUY') {
      continue
    }
    for (const ingredient of recipe.ingredients) {
      if (targetIds.has(ingredient.itemId)) {
        continue
      }
      const subHq = qualityOverrides[ingredient.itemId] === 'HQ'
      if (findRecipe(model, ingredient.itemId, subHq)) {
        choices[ingredient.itemId] = 'BUY'
      }
    }
  }
  return { targetLocks, choices }
}

const STORAGE_KEY = 'ffxiv-market.planner'

// localStorage can throw (quota, private mode) or hold malformed JSON; neither
// may break in-memory state updates.
const safeLocalStorage: StateStorage = {
  getItem: (name) => {
    try {
      const raw = localStorage.getItem(name)
      if (raw !== null) {
        JSON.parse(raw)
      }
      return raw
    } catch {
      try {
        localStorage.removeItem(name)
      } catch {
        // Ignore storage failures.
      }
      return null
    }
  },
  setItem: (name, value) => {
    try {
      localStorage.setItem(name, value)
    } catch {
      // Ignore storage failures; in-memory updates still apply.
    }
  },
  removeItem: (name) => {
    try {
      localStorage.removeItem(name)
    } catch {
      // Ignore storage failures.
    }
  },
}

type PersistedPlannerState = Pick<
  PlannerState,
  | 'targets'
  | 'homeWorldId'
  | 'maxMoves'
  | 'includeVendors'
  | 'craftStrategy'
  | 'qualityOverrides'
  | 'manualChoices'
  | 'manualVariant'
  | 'plans'
  | 'pricesAsOf'
  | 'marketDataAsOf'
  | 'computedAt'
  | 'warnings'
  | 'selectedPlan'
  | 'resultStrategy'
  | 'solverTruncated'
  | 'dirty'
  | 'stale'
  | 'model'
  | 'pricingModel'
  | 'materialOptions'
  | 'bought'
  | 'status'
>

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function mergePersisted(persisted: unknown, current: PlannerState): PlannerState {
  if (!isRecord(persisted)) {
    return current
  }
  const array = <T>(value: unknown, fallback: T[]): T[] =>
    Array.isArray(value) ? (value as T[]) : fallback
  const record = <T>(value: unknown, fallback: T): T =>
    isRecord(value) ? (value as T) : fallback
  const nullable = <T>(value: unknown, valid: (value: unknown) => boolean, fallback: T): T =>
    value === null || valid(value) ? (value as T) : fallback
  const oneOf = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
    typeof value === 'string' && (allowed as readonly string[]).includes(value)
      ? (value as T)
      : fallback
  const finiteOrNull = (value: unknown, fallback: number | null): number | null =>
    value === null || (typeof value === 'number' && Number.isFinite(value))
      ? (value as number | null)
      : fallback
  const plans = array<PlanOption>(persisted.plans, current.plans)
  const status: Status = plans.length > 0 ? 'success' : 'idle'
  return {
    ...current,
    targets: array<Target>(persisted.targets, current.targets),
    homeWorldId:
      typeof persisted.homeWorldId === 'number' ? persisted.homeWorldId : current.homeWorldId,
    maxMoves:
      typeof persisted.maxMoves === 'number' ? persisted.maxMoves : current.maxMoves,
    includeVendors:
      typeof persisted.includeVendors === 'boolean'
        ? persisted.includeVendors
        : current.includeVendors,
    craftStrategy: oneOf(
      persisted.craftStrategy,
      ['AUTO', 'TARGET_ONLY', 'FULL_TREE', 'MANUAL'] as const,
      current.craftStrategy,
    ),
    qualityOverrides: record<Record<number, Quality>>(
      persisted.qualityOverrides,
      current.qualityOverrides,
    ),
    manualChoices: record<Record<number, ManualMode>>(
      persisted.manualChoices,
      current.manualChoices,
    ),
    manualVariant: oneOf(persisted.manualVariant, ['optimal', 'unit'] as const, current.manualVariant),
    plans,
    pricesAsOf: nullable<string | null>(
      persisted.pricesAsOf,
      (value) => typeof value === 'string',
      current.pricesAsOf,
    ),
    marketDataAsOf: nullable<string | null>(
      persisted.marketDataAsOf,
      (value) => typeof value === 'string',
      current.marketDataAsOf,
    ),
    computedAt: finiteOrNull(persisted.computedAt, current.computedAt),
    warnings: array<string>(persisted.warnings, current.warnings),
    selectedPlan:
      typeof persisted.selectedPlan === 'number' ? persisted.selectedPlan : current.selectedPlan,
    resultStrategy: nullable<UiCraftStrategy | null>(
      persisted.resultStrategy,
      (value) => typeof value === 'string',
      current.resultStrategy,
    ),
    solverTruncated:
      typeof persisted.solverTruncated === 'boolean'
        ? persisted.solverTruncated
        : current.solverTruncated,
    dirty: typeof persisted.dirty === 'boolean' ? persisted.dirty : current.dirty,
    stale: typeof persisted.stale === 'boolean' ? persisted.stale : current.stale,
    model: nullable<PlanModelResponse | null>(
      persisted.model,
      (value) => isRecord(value),
      current.model,
    ),
    pricingModel: nullable<PlanModelResponse | null>(
      persisted.pricingModel,
      (value) => isRecord(value),
      current.pricingModel,
    ),
    materialOptions: array<PlanModelItem>(persisted.materialOptions, current.materialOptions),
    bought: array<string>(persisted.bought, current.bought),
    status,
    restored: status === 'success',
  }
}

export const usePlannerStore = create<PlannerState>()(
  persist(
    (set, get) => {
  // Target locks captured on entering MANUAL, restored when leaving it.
  let savedTargetLocks: Record<number, LockMode> | null = null
  // Unlocked pricing model for quick estimates: fetched only on an explicit
  // user action (entering MANUAL or pressing Calculate), never on a timer.
  let pricingGeneration = 0
  let pricingInFlight = false

  const cancelPricingRefresh = () => {
    pricingGeneration += 1
    // Any request still in flight is now stale; allow a later explicit fetch.
    pricingInFlight = false
  }

  const refreshPricingModel = async (): Promise<void> => {
    if (get().craftStrategy !== 'MANUAL' || pricingInFlight) {
      return
    }
    const state = get()
    if (state.targets.length === 0) {
      set({ pricingModel: null })
      return
    }
    const token = ++pricingGeneration
    pricingInFlight = true
    try {
      const body = buildPricingRequest({
        homeWorldId: state.homeWorldId,
        targets: state.targets,
        maxMoves: state.maxMoves,
        includeVendors: state.includeVendors,
        qualityOverrides: state.qualityOverrides,
      })
      const fetched = await fetchPlanModel(body)
      if (token === pricingGeneration) {
        const latest = get()
        if (
          latest.craftStrategy === 'MANUAL' &&
          latest.plans.length === 0 &&
          latest.targets.length > 0
        ) {
          const seed = defaultManualSeed(fetched, latest.targets, latest.qualityOverrides)
          const seeded = applyManualSeed(latest.targets, latest.manualChoices, seed)
          set({ pricingModel: fetched, ...seeded })
        } else {
          // Read-only: never touches plans/model/resultStrategy or the solver.
          set({ pricingModel: fetched })
        }
      }
    } catch {
      if (token === pricingGeneration) {
        // Fall back to the locked model in the panel.
        set({ pricingModel: null })
      }
    } finally {
      if (token === pricingGeneration) {
        pricingInFlight = false
      }
    }
  }

  /**
   * Materialises the current plan's modes into the store after a MANUAL solve.
   * Only AUTO targets receive a lock and existing subcraft choices always win,
   * so a later Pareto switch does not rewrite the user's/initial choices.
   */
  const manualSeedPatch = (
    model: PlanModelResponse,
    plans: PlanOption[],
  ): Partial<Pick<PlannerState, 'targets' | 'manualChoices'>> => {
    const state = get()
    const plan = plans[0]
    if (state.craftStrategy !== 'MANUAL' || !plan) {
      return {}
    }
    const seed = seedManualChoices(model, plan, state.targets, state.qualityOverrides)
    return applyManualSeed(state.targets, state.manualChoices, seed)
  }

  return {
  meta: null,
  metaLoading: false,
  metaError: false,

  targets: [],
  homeWorldId: DEFAULT_HOME_WORLD_ID,
  maxMoves: 8,
  includeVendors: true,
  craftStrategy: 'AUTO',
  qualityOverrides: {},
  materialOptions: [],
  model: null,
  pricingModel: null,
  manualChoices: {},
  manualVariant: 'optimal',

  status: 'idle',
  isRefreshing: false,
  dirty: false,
  restored: false,
  error: null,
  solverProgress: null,

  plans: [],
  pricesAsOf: null,
  marketDataAsOf: null,
  computedAt: null,
  stale: false,
  warnings: [],
  selectedPlan: 0,
  resultStrategy: null,
  solverTruncated: false,
  itemsUnavailable: null,
  bought: [],

  loadMeta: async () => {
    const state = get()
    if (state.meta || state.metaLoading) {
      return
    }
    set({ metaLoading: true, metaError: false })
    try {
      const meta = await fetchMeta()
      const latest = get()
      const worlds = getHomeWorlds(meta)
      const current = latest.homeWorldId
      const exists = worlds.some((world) => world.id === current)
      const maxMovesLimit = meta.limits?.maxMoves ?? FALLBACK_MAX_MOVES
      const homeWorldId = exists ? current : (worlds[0]?.id ?? current)
      const maxMoves = Math.min(latest.maxMoves, maxMovesLimit)
      const repaired = homeWorldId !== current || maxMoves !== latest.maxMoves
      set({
        meta,
        metaLoading: false,
        homeWorldId,
        maxMoves,
        dirty: latest.dirty || (repaired && latest.plans.length > 0),
      })
    } catch {
      set({ metaLoading: false, metaError: true })
    }
  },

  addTarget: (item) => {
    const state = get()
    // Non-marketable items can never be solved (contract returns 422 NOT_TRADEABLE).
    if (!item.marketable) {
      return
    }
    const maxTargets = state.meta?.limits?.maxTargets ?? FALLBACK_MAX_TARGETS
    if (state.targets.length >= maxTargets) {
      return
    }
    if (state.targets.some((target) => target.itemId === item.id)) {
      return
    }
    cancelPricingRefresh()
    set({
      targets: [
        ...state.targets,
        {
          itemId: item.id,
          name: item.name,
          iconUrl: item.iconUrl ?? '',
          quantity: 1,
          lock: 'AUTO',
          quality: 'NQ',
          canBeHq: item.canBeHq,
        },
      ],
      model: null,
      pricingModel: null,
      manualChoices: {},
      dirty: state.plans.length > 0,
      stale: false,
      itemsUnavailable: null,
    })
  },

  removeTarget: (itemId) => {
    const state = get()
    const targets = state.targets.filter((target) => target.itemId !== itemId)
    if (targets.length === 0) {
      set({
        targets,
        plans: [],
        pricesAsOf: null,
        marketDataAsOf: null,
        computedAt: null,
        stale: false,
        warnings: [],
        selectedPlan: 0,
        status: 'idle',
        error: null,
        dirty: false,
        isRefreshing: false,
        solverProgress: null,
        resultStrategy: null,
        solverTruncated: false,
        itemsUnavailable: null,
        materialOptions: [],
        qualityOverrides: {},
        model: null,
        pricingModel: null,
        manualChoices: {},
        bought: [],
        restored: false,
      })
      cancelPricingRefresh()
      return
    }
    set({
      targets,
      model: null,
      pricingModel: null,
      manualChoices: {},
      dirty: state.plans.length > 0,
      stale: false,
      itemsUnavailable: null,
    })
    cancelPricingRefresh()
  },

  setQuantity: (itemId, quantity) => {
    const state = get()
    cancelPricingRefresh()
    set({
      targets: state.targets.map((target) =>
        target.itemId === itemId ? { ...target, quantity: clampQuantity(quantity) } : target,
      ),
      dirty: state.plans.length > 0,
      stale: false,
      itemsUnavailable: null,
    })
  },

  setLock: (itemId, lock) => {
    const state = get()
    set({
      targets: state.targets.map((target) =>
        target.itemId === itemId ? { ...target, lock } : target,
      ),
      dirty: state.plans.length > 0,
      stale: false,
      itemsUnavailable: null,
    })
  },

  setTargetQuality: (itemId, quality) => {
    const state = get()
    cancelPricingRefresh()
    set({
      targets: state.targets.map((target) =>
        target.itemId === itemId
          ? { ...target, quality: target.canBeHq ? quality : 'NQ' }
          : target,
      ),
      dirty: state.plans.length > 0,
      stale: false,
      itemsUnavailable: null,
    })
  },

  setHomeWorld: (worldId) => {
    const state = get()
    cancelPricingRefresh()
    set({
      homeWorldId: worldId,
      dirty: state.plans.length > 0,
      stale: false,
    })
  },

  setMaxMoves: (moves) => {
    const state = get()
    const limit = state.meta?.limits?.maxMoves ?? FALLBACK_MAX_MOVES
    cancelPricingRefresh()
    set({
      maxMoves: Math.min(limit, Math.max(0, Math.round(moves))),
      dirty: state.plans.length > 0,
      stale: false,
      itemsUnavailable: null,
    })
  },

  setIncludeVendors: (include) => {
    const state = get()
    cancelPricingRefresh()
    set({
      includeVendors: include,
      dirty: state.plans.length > 0,
      stale: false,
      itemsUnavailable: null,
    })
  },

  setCraftStrategy: (craftStrategy) => {
    const state = get()

    if (craftStrategy !== 'MANUAL') {
      let targets = state.targets
      if (state.craftStrategy === 'MANUAL' && savedTargetLocks) {
        const saved = savedTargetLocks
        targets = state.targets.map((target) => {
          const lock = saved[target.itemId]
          return lock === undefined ? target : { ...target, lock }
        })
      }
      if (state.craftStrategy === 'MANUAL') {
        savedTargetLocks = null
      }
      cancelPricingRefresh()
      set({
        craftStrategy,
        targets,
        pricingModel: null,
        dirty: state.plans.length > 0,
        stale: false,
        itemsUnavailable: null,
      })
      return
    }

    if (state.craftStrategy !== 'MANUAL') {
      const saved: Record<number, LockMode> = {}
      for (const target of state.targets) {
        saved[target.itemId] = target.lock
      }
      savedTargetLocks = saved
    }

    const model = state.model
    let targets = state.targets
    let manualChoices = state.manualChoices
    const canSeed = model !== null && state.plans.length > 0

    if (model && canSeed) {
      const plan = state.plans[state.selectedPlan] ?? state.plans[0]
      const seed = seedManualChoices(
        model,
        plan,
        state.targets,
        state.qualityOverrides,
      )
      targets = state.targets.map((target) => {
        const lock = seed.targetLocks[target.itemId]
        return lock ? { ...target, lock } : target
      })
      manualChoices = { ...state.manualChoices, ...seed.choices }
    }

    set({
      craftStrategy,
      targets,
      pricingModel: null,
      manualChoices,
      dirty: state.plans.length > 0,
      stale: false,
      itemsUnavailable: null,
    })

    if (state.craftStrategy !== 'MANUAL' && state.targets.length > 0) {
      // Explicit user action: prepare prices for the manual panel once.
      void refreshPricingModel()
    }
  },

  setQualityOverride: (itemId, hq) => {
    const state = get()
    cancelPricingRefresh()
    const qualityOverrides = { ...state.qualityOverrides }
    if (hq) {
      qualityOverrides[itemId] = 'HQ'
    } else {
      delete qualityOverrides[itemId]
    }
    set({
      qualityOverrides,
      dirty: state.plans.length > 0,
      stale: false,
      itemsUnavailable: null,
    })
  },

  clearQualityOverrides: () => {
    const state = get()
    cancelPricingRefresh()
    set({
      qualityOverrides: {},
      dirty: state.plans.length > 0,
      stale: false,
      itemsUnavailable: null,
    })
  },

  setManualChoice: (itemId, mode) => {
    const state = get()
    set({
      manualChoices: { ...state.manualChoices, [itemId]: mode },
      dirty: state.plans.length > 0,
      stale: false,
      itemsUnavailable: null,
    })
  },

  clearManualChoices: () => {
    const state = get()
    set({
      manualChoices: {},
      dirty: state.plans.length > 0,
      stale: false,
      itemsUnavailable: null,
    })
  },

  setManualVariant: (manualVariant) => {
    set({ manualVariant })
  },

  dismissItemsUnavailable: () => {
    const state = get()
    set({
      itemsUnavailable: null,
      error: state.error?.kind === 'itemsUnavailable' ? null : state.error,
      status: state.status === 'error' && state.plans.length === 0 ? 'idle' : state.status,
    })
  },

  toggleBought: (key) => {
    const bought = get().bought
    set({
      bought: bought.includes(key) ? bought.filter((item) => item !== key) : [...bought, key],
    })
  },

  clearBought: () => {
    set({ bought: [] })
  },

  selectPlan: (index) => {
    const state = get()
    if (state.selectedPlan === index) {
      return
    }
    set({ selectedPlan: index, bought: [] })
  },

  cancelSolve: () => {
    modelAbortController?.abort()
    cancelWorkerSolve()
  },

  calculate: async (options) => {
    const state = get()
    if (state.targets.length === 0) {
      return
    }
    if (state.status === 'loading' || state.isRefreshing || state.solverProgress) {
      return
    }

    const requestedMoves = state.maxMoves
    const uiStrategy = state.craftStrategy
    const body = buildPlanRequest({
      homeWorldId: state.homeWorldId,
      targets: state.targets,
      maxMoves: state.maxMoves,
      includeVendors: state.includeVendors,
      craftStrategy: uiStrategy,
      manualChoices: state.manualChoices,
      qualityOverrides: state.qualityOverrides,
      model: state.model ?? state.pricingModel,
      plan: state.plans[state.selectedPlan] ?? state.plans[0] ?? null,
      refresh: options?.refresh ?? false,
      allowCraftFallback: options?.allowCraftFallback ?? false,
    })
    const key = requestKey(body)
    const hasPlans = state.plans.length > 0
    const controller = new AbortController()
    modelAbortController = controller
    let cancelled = false

    set({
      status: hasPlans ? 'success' : 'loading',
      isRefreshing: hasPlans,
      restored: false,
      error: null,
      stale: false,
      itemsUnavailable: null,
    })

    try {
      const model = await fetchPlanModel(body, controller.signal)

      set({ ...materialState(model, get().qualityOverrides), model })

      if (
        cachedResult &&
        cachedResult.key === key &&
        cachedResult.pricesAsOf === model.pricesAsOf &&
        cachedResult.plans.length > 0
      ) {
        set({
          ...manualSeedPatch(model, cachedResult.plans),
          plans: cachedResult.plans,
          pricesAsOf: cachedResult.pricesAsOf,
          marketDataAsOf: cachedResult.marketDataAsOf,
          computedAt: cachedResult.computedAt,
          warnings: cachedResult.warnings,
          selectedPlan: 0,
          status: 'success',
          isRefreshing: false,
          restored: false,
          dirty: false,
          stale: true,
          error: null,
          resultStrategy: uiStrategy,
          solverTruncated: cachedResult.solverTruncated,
          itemsUnavailable: null,
          bought: [],
        })
        return
      }

      set({ solverProgress: { phase: 'loading' } })

      const outcome = await solveInWorker(model, {
        maxMoves: body.maxMoves,
        timeLimitSec: DEFAULT_TIME_LIMIT_SEC,
        budgetMs: defaultBudgetMs(body.maxMoves),
        limits: resolveLimits(state.meta?.limits, state.meta?.routeCost, state.meta?.travel),
        onProgress: (progress) => set({ solverProgress: progress }),
      })

      if (outcome.cancelled) {
        set({
          status: hasPlans ? 'success' : 'idle',
          isRefreshing: false,
          solverProgress: null,
          error: null,
        })
        return
      }

      if (outcome.plans.length === 0) {
        throw new SolverFailureError('infeasible', `No feasible plan within ${requestedMoves} moves`)
      }

      const computedAt = Date.now()
      cachedResult = {
        key,
        pricesAsOf: model.pricesAsOf,
        marketDataAsOf: model.marketDataAsOf ?? null,
        computedAt,
        plans: outcome.plans,
        warnings: model.warnings ?? [],
        strategy: uiStrategy,
        solverTruncated: outcome.truncated,
      }

      set({
        ...manualSeedPatch(model, outcome.plans),
        plans: outcome.plans,
        pricesAsOf: model.pricesAsOf,
        marketDataAsOf: model.marketDataAsOf ?? null,
        computedAt,
        warnings: model.warnings ?? [],
        selectedPlan: 0,
        status: 'success',
        isRefreshing: false,
        restored: false,
        dirty: false,
        stale: false,
        error: null,
        resultStrategy: uiStrategy,
        solverTruncated: outcome.truncated,
        itemsUnavailable: null,
        bought: [],
      })
    } catch (error) {
      if (controller.signal.aborted) {
        cancelled = true
        set({
          status: hasPlans ? 'success' : 'idle',
          isRefreshing: false,
          error: null,
        })
        return
      }
      if (error instanceof SolverCancelledError) {
        set({
          status: hasPlans ? 'success' : 'idle',
          isRefreshing: false,
          error: null,
        })
        return
      }
      const appError = mapError(error, requestedMoves)
      set({
        error: appError,
        status: hasPlans ? 'success' : 'error',
        isRefreshing: false,
        itemsUnavailable:
          appError.kind === 'itemsUnavailable'
            ? {
                items: appError.items ?? [],
                canCraftFallback: appError.canCraftFallback ?? false,
              }
            : null,
      })
    } finally {
      if (modelAbortController === controller) {
        modelAbortController = null
      }
      set({ solverProgress: null })
      if (!cancelled && uiStrategy === 'MANUAL') {
        // The user asked for a calculation: refresh the unlocked panel prices
        // too, without forcing a market refresh (`refresh: false`).
        void refreshPricingModel()
      }
    }
  },
  }
    },
    {
      name: STORAGE_KEY,
      version: 1,
      storage: createJSONStorage<PersistedPlannerState>(() => safeLocalStorage),
      partialize: (state): PersistedPlannerState => ({
        targets: state.targets,
        homeWorldId: state.homeWorldId,
        maxMoves: state.maxMoves,
        includeVendors: state.includeVendors,
        craftStrategy: state.craftStrategy,
        qualityOverrides: state.qualityOverrides,
        manualChoices: state.manualChoices,
        manualVariant: state.manualVariant,
        plans: state.plans,
        pricesAsOf: state.pricesAsOf,
        marketDataAsOf: state.marketDataAsOf,
        computedAt: state.computedAt,
        warnings: state.warnings,
        selectedPlan: state.selectedPlan,
        resultStrategy: state.resultStrategy,
        solverTruncated: state.solverTruncated,
        dirty: state.dirty,
        stale: state.stale,
        model: state.model,
        pricingModel: state.pricingModel,
        materialOptions: state.materialOptions,
        bought: state.bought,
        status: state.plans.length > 0 ? 'success' : 'idle',
      }),
      merge: mergePersisted,
    },
  ),
)
