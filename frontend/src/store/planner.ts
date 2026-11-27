import { create } from 'zustand'

import { ApiError, fetchMeta, fetchPlans } from '../api/client'
import type {
  ItemSummary,
  LockMode as ApiLockMode,
  MetaResponse,
  PlanOption,
  PlanRequest,
} from '../api/types'
import { getHomeWorlds } from '../lib/worlds'

export const MAX_TARGETS = 10
export const DEFAULT_HOME_WORLD_ID = 39

export type LockMode = 'AUTO' | ApiLockMode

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
  | 'unknown'

export interface AppError {
  kind: AppErrorKind
  status: number
  detail?: string
  maxMoves?: number
}

type Status = 'idle' | 'loading' | 'success' | 'error'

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

  plans: PlanOption[]
  pricesAsOf: string | null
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
  calculate: (options?: { refresh?: boolean }) => Promise<void>
}

function mapError(error: unknown, requestedMoves: number): AppError {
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

  plans: [],
  pricesAsOf: null,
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
        warnings: [],
        selectedPlan: 0,
        status: 'idle',
        error: null,
        dirty: false,
        isRefreshing: false,
      })
      return
    }
    set({ targets, dirty: state.plans.length > 0 })
  },

  setQuantity: (itemId, quantity) => {
    const state = get()
    set({
      targets: state.targets.map((target) =>
        target.itemId === itemId ? { ...target, quantity: clampQuantity(quantity) } : target,
      ),
      dirty: state.plans.length > 0,
    })
  },

  setLock: (itemId, lock) => {
    const state = get()
    set({
      targets: state.targets.map((target) =>
        target.itemId === itemId ? { ...target, lock } : target,
      ),
      dirty: state.plans.length > 0,
    })
  },

  setHomeWorld: (worldId) => {
    const state = get()
    set({ homeWorldId: worldId, dirty: state.plans.length > 0 })
  },

  setMaxMoves: (moves) => {
    const state = get()
    set({
      maxMoves: Math.min(20, Math.max(0, Math.round(moves))),
      dirty: state.plans.length > 0,
    })
  },

  setIncludeVendors: (include) => {
    const state = get()
    set({ includeVendors: include, dirty: state.plans.length > 0 })
  },

  selectPlan: (index) => {
    set({ selectedPlan: index })
  },

  calculate: async (options) => {
    const state = get()
    if (state.targets.length === 0) {
      return
    }
    if (state.status === 'loading' || state.isRefreshing) {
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

    const hasPlans = state.plans.length > 0
    set({
      status: hasPlans ? 'success' : 'loading',
      isRefreshing: hasPlans,
      error: null,
    })

    try {
      const response = await fetchPlans(body)
      set({
        plans: response.plans ?? [],
        pricesAsOf: response.pricesAsOf,
        warnings: response.warnings ?? [],
        selectedPlan: 0,
        status: 'success',
        isRefreshing: false,
        dirty: false,
      })
    } catch (error) {
      set({
        error: mapError(error, requestedMoves),
        status: hasPlans ? 'success' : 'error',
        isRefreshing: false,
      })
    }
  },
}))
