import { create } from 'zustand'

import { ApiError, fetchMeta, fetchPlanModel, fetchPlans } from '../api/client'
import type {
  ItemSummary,
  LockMode as ApiLockMode,
  MetaResponse,
  PlanOption,
  PlanRequest,
} from '../api/types'
import { getHomeWorlds } from '../lib/worlds'
import {
  cancelWorkerSolve,
  solveInWorker,
  SolverCancelledError,
  SolverFailureError,
} from '../solver/client'
import type { SolveProgress } from '../solver/solve'

export const MAX_TARGETS = 10
export const DEFAULT_HOME_WORLD_ID = 39

export type LockMode = 'AUTO' | ApiLockMode
export type SolverMode = 'wasm' | 'server'

export interface Target {
  itemId: number
  name: string
  iconUrl: string
  quantity: number
  lock: LockMode
}

export type AppErrorKind =
  | 'badRequest'
  | 'notFound'
  | 'infeasible'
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
}

type Status = 'idle' | 'loading' | 'success' | 'error'

interface CachedResult {
  key: string
  pricesAsOf: string
  computedAt: number
  plans: PlanOption[]
  warnings: string[]
  mode: SolverMode
  truncated: boolean
}

interface PlannerState {
  meta: MetaResponse | null
  metaLoading: boolean
  metaError: boolean

  targets: Target[]
  homeWorldId: number
  maxMoves: number
  includeVendors: boolean

  status: Status
  isRefreshing: boolean
  dirty: boolean
  error: AppError | null
  solverProgress: SolveProgress | null

  plans: PlanOption[]
  pricesAsOf: string | null
  computedAt: number | null
  stale: boolean
  solverMode: SolverMode | null
  solverTruncated: boolean
  warnings: string[]
  selectedPlan: number

  loadMeta: () => Promise<void>
  addTarget: (item: ItemSummary) => void
  removeTarget: (itemId: number) => void
  setQuantity: (itemId: number, quantity: number) => void
  setLock: (itemId: number, lock: LockMode) => void
  setHomeWorld: (worldId: number) => void
  setMaxMoves: (moves: number) => void
  setIncludeVendors: (include: boolean) => void
  selectPlan: (index: number) => void
  cancelSolve: () => void
  calculate: (options?: { refresh?: boolean; server?: boolean }) => Promise<void>
}

// Module-level cache survives component unmounts, but not a page reload.
let cachedResult: CachedResult | null = null

function requestKey(body: PlanRequest): string {
  const locks = Object.fromEntries(
    Object.entries(body.locks ?? {}).sort(([left], [right]) => Number(left) - Number(right)),
  )
  return JSON.stringify({
    homeWorldId: body.homeWorldId,
    targets: [...body.targets].sort((left, right) => left.itemId - right.itemId),
    maxMoves: body.maxMoves,
    includeVendors: body.includeVendors,
    locks,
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
    if (error.code === 'plan_infeasible' || error.status === 422) {
      return {
        kind: 'infeasible',
        status: error.status,
        detail: error.detail,
        maxMoves: requestedMoves,
      }
    }
    if (error.status === 429 || error.status === 503) {
      return { kind: 'busy', status: error.status, detail: error.detail }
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

export const usePlannerStore = create<PlannerState>()((set, get) => ({
  meta: null,
  metaLoading: false,
  metaError: false,

  targets: [],
  homeWorldId: DEFAULT_HOME_WORLD_ID,
  maxMoves: 8,
  includeVendors: true,

  status: 'idle',
  isRefreshing: false,
  dirty: false,
  error: null,
  solverProgress: null,

  plans: [],
  pricesAsOf: null,
  computedAt: null,
  stale: false,
  solverMode: null,
  solverTruncated: false,
  warnings: [],
  selectedPlan: 0,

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
      set({
        meta,
        metaLoading: false,
        homeWorldId: exists ? current : (worlds[0]?.id ?? current),
      })
    } catch {
      set({ metaLoading: false, metaError: true })
    }
  },

  addTarget: (item) => {
    const state = get()
    if (state.targets.length >= MAX_TARGETS) {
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
          iconUrl: item.iconUrl,
          quantity: 1,
          lock: 'AUTO',
        },
      ],
      dirty: state.plans.length > 0,
      stale: false,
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
      })
      return
    }
    set({ targets, dirty: state.plans.length > 0, stale: false })
  },

  setQuantity: (itemId, quantity) => {
    const state = get()
    set({
      targets: state.targets.map((target) =>
        target.itemId === itemId ? { ...target, quantity: clampQuantity(quantity) } : target,
      ),
      dirty: state.plans.length > 0,
      stale: false,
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
    })
  },

  setHomeWorld: (worldId) => {
    const state = get()
    set({ homeWorldId: worldId, dirty: state.plans.length > 0, stale: false })
  },

  setMaxMoves: (moves) => {
    const state = get()
    set({
      maxMoves: Math.min(20, Math.max(0, Math.round(moves))),
      dirty: state.plans.length > 0,
      stale: false,
    })
  },

  setIncludeVendors: (include) => {
    const state = get()
    set({ includeVendors: include, dirty: state.plans.length > 0, stale: false })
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
      })),
      maxMoves: state.maxMoves,
      includeVendors: state.includeVendors,
      locks,
      refresh: options?.refresh ?? false,
    }
    const key = requestKey(body)
    const hasPlans = state.plans.length > 0

    set({
      status: hasPlans ? 'success' : 'loading',
      isRefreshing: hasPlans,
      error: null,
      stale: false,
      solverTruncated: false,
    })

    try {
      if (options?.server) {
        const response = await fetchPlans(body)
        const computedAt = Date.now()
        const plans = response.plans ?? []
        cachedResult = {
          key,
          pricesAsOf: response.pricesAsOf,
          computedAt,
          plans,
          warnings: response.warnings ?? [],
          mode: 'server',
          truncated: false,
        }
        set({
          plans,
          pricesAsOf: response.pricesAsOf,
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
        })
        return
      }

      const model = await fetchPlanModel(body)

      if (
        cachedResult &&
        cachedResult.key === key &&
        cachedResult.pricesAsOf === model.pricesAsOf &&
        cachedResult.plans.length > 0
      ) {
        set({
          plans: cachedResult.plans,
          pricesAsOf: cachedResult.pricesAsOf,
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
        })
        return
      }

      set({ solverProgress: { phase: 'loading' } })

      const outcome = await solveInWorker(model, {
        maxMoves: body.maxMoves,
        timeLimitSec: 0.4,
        budgetMs: 8_000,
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
        computedAt,
        plans: outcome.plans,
        warnings: model.warnings ?? [],
        mode: 'wasm',
        truncated: outcome.truncated,
      }

      set({
        plans: outcome.plans,
        pricesAsOf: model.pricesAsOf,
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
      set({
        error: mapError(error, requestedMoves),
        status: hasPlans ? 'success' : 'error',
        isRefreshing: false,
      })
    } finally {
      set({ solverProgress: null })
    }
  },
}))
