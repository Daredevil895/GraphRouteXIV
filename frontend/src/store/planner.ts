import { create } from 'zustand'

import { ApiError, fetchMeta, fetchPlanModel, fetchPlans } from '../api/client'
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
export type SolverMode = 'wasm' | 'server'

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
  mode: SolverMode
  truncated: boolean
  strategy: CraftStrategy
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
  craftStrategy: CraftStrategy
  qualityOverrides: Record<number, Quality>
  materialOptions: PlanModelItem[]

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
  solverMode: SolverMode | null
  solverTruncated: boolean
  warnings: string[]
  selectedPlan: number
  resultStrategy: CraftStrategy | null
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
  setCraftStrategy: (strategy: CraftStrategy) => void
  setQualityOverride: (itemId: number, hq: boolean) => void
  clearQualityOverrides: () => void
  dismissItemsUnavailable: () => void
  selectPlan: (index: number) => void
  cancelSolve: () => void
  calculate: (options?: {
    refresh?: boolean
    server?: boolean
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
    if (error.code === 'plan_infeasible' || error.status === 422) {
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

export const usePlannerStore = create<PlannerState>()((set, get) => ({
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
  solverMode: null,
  solverTruncated: false,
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
        solverMode: null,
        solverTruncated: false,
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
      })
      return
    }
    set({ targets, dirty: state.plans.length > 0, stale: false, itemsUnavailable: null })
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
    set({
      craftStrategy,
      dirty: state.plans.length > 0,
      stale: false,
      itemsUnavailable: null,
    })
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
      dirty: state.plans.length > 0,
      stale: false,
      itemsUnavailable: null,
    })
  },

  clearQualityOverrides: () => {
    const state = get()
    set({
      qualityOverrides: {},
      dirty: state.plans.length > 0,
      stale: false,
      itemsUnavailable: null,
    })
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
    if (state.status === 'loading' || state.isRefreshing || state.solverProgress) {
      return
    }

    const requestedMoves = state.maxMoves
    const locks: Record<string, ApiLockMode> = {}
    for (const target of state.targets) {
      if (target.lock !== 'AUTO') {
        locks[String(target.itemId)] = target.lock
      }
    }

    const body: PlanRequest = {
      homeWorldId: state.homeWorldId,
      targets: state.targets.map((target) => ({
        itemId: target.itemId,
        quantity: target.quantity,
        quality: target.quality,
      })),
      maxMoves: state.maxMoves,
      includeVendors: state.includeVendors,
      locks,
      refresh: options?.refresh ?? false,
      craftStrategy: state.craftStrategy,
      allowCraftFallback: options?.allowCraftFallback ?? false,
      qualityOverrides: state.qualityOverrides,
    }
    const key = requestKey(body)
    const hasPlans = state.plans.length > 0

    set({
      status: hasPlans ? 'success' : 'loading',
      isRefreshing: hasPlans,
      error: null,
      stale: false,
      solverTruncated: false,
      itemsUnavailable: null,
    })

    try {
      if (options?.server) {
        const response = await fetchPlans(body)
        const computedAt = Date.now()
        const plans = response.plans ?? []
        cachedResult = {
          key,
          pricesAsOf: response.pricesAsOf,
          marketDataAsOf: response.marketDataAsOf ?? null,
          computedAt,
          plans,
          warnings: response.warnings ?? [],
          mode: 'server',
          truncated: false,
          strategy: response.craftStrategy ?? body.craftStrategy ?? 'AUTO',
          qualityOverrides: body.qualityOverrides ?? {},
        }
        set({
          plans,
          pricesAsOf: response.pricesAsOf,
          marketDataAsOf: response.marketDataAsOf ?? null,
          computedAt,
          warnings: response.warnings ?? [],
          selectedPlan: 0,
          status: 'success',
          isRefreshing: false,
          dirty: false,
          stale: false,
          solverMode: 'server',
          solverTruncated: false,
          error: null,
          resultStrategy: cachedResult.strategy,
          resultQualityOverrides: cachedResult.qualityOverrides,
          itemsUnavailable: null,
        })

        void fetchPlanModel(body)
          .then((model) => {
            set(materialState(model, get().qualityOverrides))
          })
          .catch(() => {
            // The server fallback still works without the material list.
          })
        return
      }

      const model = await fetchPlanModel(body)

      set(materialState(model, get().qualityOverrides))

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
          solverMode: cachedResult.mode,
          solverTruncated: cachedResult.truncated,
          error: null,
          resultStrategy: cachedResult.strategy,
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
        mode: 'wasm',
        truncated: outcome.truncated,
        strategy: model.craftStrategy ?? body.craftStrategy ?? 'AUTO',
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
        solverMode: 'wasm',
        solverTruncated: outcome.truncated,
        error: null,
        resultStrategy: cachedResult.strategy,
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
}))
