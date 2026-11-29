import { create } from 'zustand'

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
  canCraft,
  collectManualItemIds,
  seedManualChoices,
  type ManualComparison,
  type ManualMode,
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
export const FALLBACK_MAX_MOVES = 20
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
  qualityOverrides: Record<number, Quality>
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
  manualComparing: boolean

  status: Status
  isRefreshing: boolean
  dirty: boolean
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
  resultQualityOverrides: Record<number, Quality>
  itemsUnavailable: ItemsUnavailableState | null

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
  compareManual: (itemId: number, hq: boolean) => Promise<ManualComparison>
  dismissItemsUnavailable: () => void
  selectPlan: (index: number) => void
  cancelSolve: () => void
  calculate: (options?: {
    refresh?: boolean
    allowCraftFallback?: boolean
  }) => Promise<void>
}

// Module-level cache survives component unmounts, but not a page reload.
let cachedResult: CachedResult | null = null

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
    const allowed =
      input.model && input.plan
        ? collectManualItemIds(input.model, input.plan, input.targets)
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

const MANUAL_RECALC_DELAY_MS = 500
const MANUAL_RECALC_RETRY_MS = 50
const MANUAL_RECALC_MAX_RETRIES = 60
const MANUAL_COMPARE_WAIT_MAX_RETRIES = 600
const PRICING_REFRESH_DELAY_MS = 150

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export const usePlannerStore = create<PlannerState>()((set, get) => {
  let recalcTimer: ReturnType<typeof setTimeout> | null = null
  // Bumped by every schedule/compare/target change. Loops compare their token
  // before touching the solver, so a superseded loop can never call calculate().
  let recalcGeneration = 0
  // Set when a choice changed but its recalculation has not run yet.
  let manualRecalcRequested = false
  let compareRunToken = 0
  // Target locks captured on entering MANUAL, restored when leaving it.
  let savedTargetLocks: Record<number, LockMode> | null = null
  // Unlocked pricing model for quick estimates: never touches the main solve.
  let pricingTimer: ReturnType<typeof setTimeout> | null = null
  let pricingGeneration = 0
  let pricingInFlight = false
  let pricingQueued = false

  const cancelPendingRecalc = () => {
    if (recalcTimer !== null) {
      clearTimeout(recalcTimer)
      recalcTimer = null
    }
  }

  const invalidateRecalc = () => {
    recalcGeneration += 1
    cancelPendingRecalc()
  }

  const runManualRecalc = async (token: number, attempt = 0): Promise<void> => {
    if (token !== recalcGeneration) {
      return
    }
    const state = get()
    if (state.craftStrategy !== 'MANUAL' || state.plans.length === 0) {
      return
    }
    if (state.manualComparing) {
      // A What-if comparison owns the worker; never cancel its solve.
      if (attempt >= MANUAL_COMPARE_WAIT_MAX_RETRIES) {
        return
      }
      await sleep(MANUAL_RECALC_RETRY_MS)
      return runManualRecalc(token, attempt + 1)
    }
    if (state.status === 'loading' || state.isRefreshing || state.solverProgress) {
      // Supersede the running solve, then retry until the store is idle.
      cancelWorkerSolve()
      if (attempt >= MANUAL_RECALC_MAX_RETRIES) {
        return
      }
      await sleep(MANUAL_RECALC_RETRY_MS)
      return runManualRecalc(token, attempt + 1)
    }
    // Re-check the world after every await: the user may have left MANUAL or
    // started another change (which bumps the generation).
    if (token !== recalcGeneration) {
      return
    }
    const latest = get()
    if (
      latest.craftStrategy !== 'MANUAL' ||
      latest.manualComparing ||
      latest.plans.length === 0
    ) {
      return
    }
    manualRecalcRequested = false
    await latest.calculate()
  }

  const scheduleManualRecalc = (delay = MANUAL_RECALC_DELAY_MS) => {
    const state = get()
    if (state.craftStrategy !== 'MANUAL' || state.plans.length === 0) {
      return
    }
    invalidateRecalc()
    manualRecalcRequested = true
    const token = recalcGeneration
    recalcTimer = setTimeout(() => {
      recalcTimer = null
      void runManualRecalc(token)
    }, delay)
  }

  const cancelPricingRefresh = () => {
    pricingGeneration += 1
    pricingQueued = false
    if (pricingTimer !== null) {
      clearTimeout(pricingTimer)
      pricingTimer = null
    }
  }

  const runPricingFetch = async (token: number): Promise<void> => {
    if (token !== pricingGeneration || get().craftStrategy !== 'MANUAL') {
      return
    }
    if (pricingInFlight) {
      // The in-flight request will pick the latest generation when it finishes.
      pricingQueued = true
      return
    }

    const state = get()
    if (state.targets.length === 0) {
      set({ pricingModel: null })
      return
    }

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
        // Read-only: never touches plans/model/resultStrategy or the solver.
        set({ pricingModel: fetched })
      }
    } catch {
      if (token === pricingGeneration) {
        // Fall back to the locked model in the panel.
        set({ pricingModel: null })
      }
    } finally {
      pricingInFlight = false
      if (pricingQueued) {
        pricingQueued = false
        if (get().craftStrategy === 'MANUAL') {
          void runPricingFetch(pricingGeneration)
        }
      }
    }
  }

  const schedulePricingRefresh = (delay = PRICING_REFRESH_DELAY_MS) => {
    if (get().craftStrategy !== 'MANUAL') {
      return
    }
    pricingGeneration += 1
    if (pricingTimer !== null) {
      clearTimeout(pricingTimer)
    }
    const token = pricingGeneration
    pricingTimer = setTimeout(() => {
      pricingTimer = null
      void runPricingFetch(token)
    }, delay)
  }

  const waitForIdleSolver = async (attempt = 0): Promise<boolean> => {
    const state = get()
    if (state.status !== 'loading' && !state.isRefreshing && !state.solverProgress) {
      return true
    }
    cancelWorkerSolve()
    if (attempt >= MANUAL_RECALC_MAX_RETRIES) {
      return false
    }
    await sleep(MANUAL_RECALC_RETRY_MS)
    return waitForIdleSolver(attempt + 1)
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
  manualComparing: false,

  status: 'idle',
  isRefreshing: false,
  dirty: false,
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
  resultQualityOverrides: {},
  itemsUnavailable: null,

  loadMeta: async () => {
    const state = get()
    if (state.meta || state.metaLoading) {
      return
    }
    set({ metaLoading: true, metaError: false })
    try {
      const meta = await fetchMeta()
      const worlds = getHomeWorlds(meta)
      const current = get().homeWorldId
      const exists = worlds.some((world) => world.id === current)
      const maxMovesLimit = meta.limits?.maxMoves ?? FALLBACK_MAX_MOVES
      set({
        meta,
        metaLoading: false,
        homeWorldId: exists ? current : (worlds[0]?.id ?? current),
        maxMoves: Math.min(get().maxMoves, maxMovesLimit),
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
    invalidateRecalc()
    manualRecalcRequested = false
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
    schedulePricingRefresh()
  },

  removeTarget: (itemId) => {
    const state = get()
    const targets = state.targets.filter((target) => target.itemId !== itemId)
    invalidateRecalc()
    manualRecalcRequested = false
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
        resultQualityOverrides: {},
        itemsUnavailable: null,
        materialOptions: [],
        qualityOverrides: {},
        model: null,
        pricingModel: null,
        manualChoices: {},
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
    schedulePricingRefresh()
  },

  setQuantity: (itemId, quantity) => {
    const state = get()
    set({
      targets: state.targets.map((target) =>
        target.itemId === itemId ? { ...target, quantity: clampQuantity(quantity) } : target,
      ),
      dirty: state.plans.length > 0,
      stale: false,
      itemsUnavailable: null,
    })
    scheduleManualRecalc()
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
    scheduleManualRecalc()
  },

  setTargetQuality: (itemId, quality) => {
    const state = get()
    set({
      targets: state.targets.map((target) =>
        target.itemId === itemId
          ? { ...target, quality: target.canBeHq ? quality : 'NQ' }
          : target,
      ),
      pricingModel: null,
      dirty: state.plans.length > 0,
      stale: false,
      itemsUnavailable: null,
    })
    scheduleManualRecalc()
    schedulePricingRefresh()
  },

  setHomeWorld: (worldId) => {
    const state = get()
    set({ homeWorldId: worldId, dirty: state.plans.length > 0, stale: false })
  },

  setMaxMoves: (moves) => {
    const state = get()
    const limit = state.meta?.limits?.maxMoves ?? FALLBACK_MAX_MOVES
    set({
      maxMoves: Math.min(limit, Math.max(0, Math.round(moves))),
      dirty: state.plans.length > 0,
      stale: false,
      itemsUnavailable: null,
    })
  },

  setIncludeVendors: (include) => {
    const state = get()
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
      invalidateRecalc()
      cancelPricingRefresh()
      manualRecalcRequested = false
      set({
        craftStrategy,
        targets,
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

    if (state.targets.length > 0) {
      schedulePricingRefresh(0)
    }
    if (canSeed) {
      // Defer one tick so leaving MANUAL in the same turn cancels the seed recalc.
      scheduleManualRecalc(0)
    }
  },

  setQualityOverride: (itemId, hq) => {
    const state = get()
    const qualityOverrides = { ...state.qualityOverrides }
    if (hq) {
      qualityOverrides[itemId] = 'HQ'
    } else {
      delete qualityOverrides[itemId]
    }
    set({
      qualityOverrides,
      pricingModel: null,
      dirty: state.plans.length > 0,
      stale: false,
      itemsUnavailable: null,
    })
    schedulePricingRefresh()
    scheduleManualRecalc()
  },

  clearQualityOverrides: () => {
    const state = get()
    set({
      qualityOverrides: {},
      pricingModel: null,
      dirty: state.plans.length > 0,
      stale: false,
      itemsUnavailable: null,
    })
    schedulePricingRefresh()
    scheduleManualRecalc()
  },

  setManualChoice: (itemId, mode) => {
    const state = get()
    set({
      manualChoices: { ...state.manualChoices, [itemId]: mode },
      dirty: state.plans.length > 0,
      stale: false,
      itemsUnavailable: null,
    })
    scheduleManualRecalc()
  },

  clearManualChoices: () => {
    const state = get()
    set({
      manualChoices: {},
      dirty: state.plans.length > 0,
      stale: false,
      itemsUnavailable: null,
    })
    scheduleManualRecalc()
  },

  compareManual: async (itemId, hq) => {
    const state = get()
    // Guard first: exactly one comparison may own the worker at a time.
    if (state.manualComparing) {
      return { buy: null, craft: null, error: 'busy' }
    }
    if (!state.model) {
      return { buy: null, craft: null, error: 'no-model' }
    }

    const hadPendingRecalc = manualRecalcRequested || recalcTimer !== null
    invalidateRecalc()
    manualRecalcRequested = false
    const runToken = ++compareRunToken
    set({ manualComparing: true })

    const result: ManualComparison = { buy: null, craft: null }
    let failure: string | undefined
    let failures = 0

    try {
      const base = buildPlanRequest({
        homeWorldId: state.homeWorldId,
        targets: state.targets,
        maxMoves: state.maxMoves,
        includeVendors: state.includeVendors,
        craftStrategy: 'MANUAL',
        manualChoices: state.manualChoices,
        qualityOverrides: state.qualityOverrides,
        model: state.model,
        plan: state.plans[state.selectedPlan] ?? state.plans[0] ?? null,
      })
      const modes: ManualMode[] = canCraft(state.model, itemId, hq)
        ? ['BUY', 'CRAFT']
        : ['BUY']

      // The worker accepts one solve at a time; run the two scenario solves
      // sequentially and never touch the main plan state.
      for (const mode of modes) {
        let sideSucceeded = false
        try {
          if (!(await waitForIdleSolver())) {
            throw new Error('solver busy')
          }
          const body: PlanRequest = {
            ...base,
            locks: { ...base.locks, [String(itemId)]: mode },
          }
          const model = await fetchPlanModel(body)
          const outcome = await solveInWorker(model, {
            maxMoves: body.maxMoves,
            timeLimitSec: DEFAULT_TIME_LIMIT_SEC,
            budgetMs: defaultBudgetMs(body.maxMoves),
            limits: resolveLimits(state.meta?.limits, state.meta?.routeCost),
          })
          if (outcome.cancelled) {
            failure = 'cancelled'
          } else if (outcome.plans.length > 0) {
            const cheapest = outcome.plans.reduce(
              (min, plan) => Math.min(min, plan.totalCost),
              Number.POSITIVE_INFINITY,
            )
            if (Number.isFinite(cheapest)) {
              if (mode === 'BUY') {
                result.buy = cheapest
              } else {
                result.craft = cheapest
              }
              sideSucceeded = true
            }
          }
        } catch (caught) {
          failure = caught instanceof Error ? caught.message : 'error'
        }
        if (!sideSucceeded) {
          failures += 1
        }
      }
    } finally {
      // A newer run must keep ownership; only the current token may clear it.
      if (compareRunToken === runToken) {
        set({ manualComparing: false })
        if (hadPendingRecalc) {
          scheduleManualRecalc()
        }
      }
    }

    if (failures > 0) {
      result.error = failure ?? 'incomplete'
    }
    return result
  },

  dismissItemsUnavailable: () => {
    const state = get()
    set({
      itemsUnavailable: null,
      error: state.error?.kind === 'itemsUnavailable' ? null : state.error,
      status: state.status === 'error' && state.plans.length === 0 ? 'idle' : state.status,
    })
  },

  selectPlan: (index) => {
    set({ selectedPlan: index })
  },

  cancelSolve: () => {
    cancelWorkerSolve()
  },

  calculate: async (options) => {
    const state = get()
    if (state.targets.length === 0) {
      return
    }
    if (state.manualComparing) {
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
      model: state.model,
      plan: state.plans[state.selectedPlan] ?? state.plans[0] ?? null,
      refresh: options?.refresh ?? false,
      allowCraftFallback: options?.allowCraftFallback ?? false,
    })
    const key = requestKey(body)
    const hasPlans = state.plans.length > 0

    set({
      status: hasPlans ? 'success' : 'loading',
      isRefreshing: hasPlans,
      error: null,
      stale: false,
      itemsUnavailable: null,
    })

    try {
      const model = await fetchPlanModel(body)

      set({ ...materialState(model, get().qualityOverrides), model })

      if (
        cachedResult &&
        cachedResult.key === key &&
        cachedResult.pricesAsOf === model.pricesAsOf &&
        cachedResult.plans.length > 0
      ) {
        set({
          plans: cachedResult.plans,
          pricesAsOf: cachedResult.pricesAsOf,
          marketDataAsOf: cachedResult.marketDataAsOf,
          computedAt: cachedResult.computedAt,
          warnings: cachedResult.warnings,
          selectedPlan: 0,
          status: 'success',
          isRefreshing: false,
          dirty: false,
          stale: true,
          error: null,
          resultStrategy: uiStrategy,
          resultQualityOverrides: cachedResult.qualityOverrides,
          itemsUnavailable: null,
        })
        return
      }

      set({ solverProgress: { phase: 'loading' } })

      const outcome = await solveInWorker(model, {
        maxMoves: body.maxMoves,
        timeLimitSec: DEFAULT_TIME_LIMIT_SEC,
        budgetMs: defaultBudgetMs(body.maxMoves),
        limits: resolveLimits(state.meta?.limits, state.meta?.routeCost),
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
        qualityOverrides: body.qualityOverrides ?? {},
      }

      set({
        plans: outcome.plans,
        pricesAsOf: model.pricesAsOf,
        marketDataAsOf: model.marketDataAsOf ?? null,
        computedAt,
        warnings: model.warnings ?? [],
        selectedPlan: 0,
        status: 'success',
        isRefreshing: false,
        dirty: false,
        stale: false,
        error: null,
        resultStrategy: uiStrategy,
        resultQualityOverrides: cachedResult.qualityOverrides,
        itemsUnavailable: null,
      })
    } catch (error) {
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
      set({ solverProgress: null })
    }
  },
  }
})
