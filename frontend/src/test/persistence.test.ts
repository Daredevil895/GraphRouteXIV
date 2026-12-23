import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ItemSummary, MetaResponse, PlanModelResponse, PlanOption } from '../api/types'

vi.mock('../api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/client')>()
  return { ...actual, fetchMeta: vi.fn(), fetchPlanModel: vi.fn() }
})

vi.mock('../solver/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../solver/client')>()
  return { ...actual, solveInWorker: vi.fn() }
})

const STORAGE_KEY = 'ffxiv-market.planner'

const item: ItemSummary = {
  id: 5371,
  name: 'Walnut Lumber',
  iconId: 22456,
  iconUrl: '/api/v1/icons/22456.png',
  marketable: true,
  canBeHq: true,
}

const plan: PlanOption = {
  moves: 1,
  totalCost: 657,
  purchases: [
    {
      worldId: 39,
      world: 'Omega',
      itemId: 5371,
      itemName: 'Walnut Lumber',
      quantity: 1,
      unitPrice: 657,
      lineTotal: 657,
      tax: 0,
      totalWithTax: 657,
      hq: false,
      vendor: null,
    },
  ],
  crafts: [],
  leftovers: [],
  worlds: ['Omega'],
}

function model(): PlanModelResponse {
  return {
    pricesAsOf: '2026-11-29T00:00:00.000Z',
    homeWorldId: 39,
    maxMoves: 8,
    worlds: [],
    items: [{ itemId: 5371, name: 'Walnut Lumber', canBeHq: true }],
    demands: [],
    recipes: [],
    lots: [],
    vendors: [],
    vendorPrices: {},
    warnings: [],
  }
}

const meta: MetaResponse = {
  patch: '7.58',
  importedAt: null,
  limits: {
    maxTargets: 2,
    maxRecipeItems: 250,
    maxMoves: 20,
    maxLotsPerSku: 60,
    maxRunsPerRecipe: 999,
    maxVendorQuantity: 999,
  },
  dataCenters: [
    {
      id: 'EU',
      name: 'EU',
      physicalDc: 'EU',
      region: 'EU',
      worlds: [{ id: 39, name: 'Omega' }],
    },
  ],
}

async function loadStore() {
  vi.resetModules()
  const [planner, client] = await Promise.all([
    import('../store/planner'),
    import('../api/client'),
  ])
  return { usePlannerStore: planner.usePlannerStore, ...client }
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('planner persistence', () => {
  it('round-trips inputs, plans, models, manual variant and bought keys', async () => {
    const first = await loadStore()
    const state = first.usePlannerStore.getState()
    state.addTarget(item)
    state.setHomeWorld(42)
    state.setMaxMoves(5)
    state.setIncludeVendors(false)
    state.setManualChoice(200, 'BUY')
    state.setManualChoice(300, 'CRAFT')
    state.setManualVariant('unit')
    first.usePlannerStore.setState({
      craftStrategy: 'MANUAL',
      model: model(),
      pricingModel: model(),
      materialOptions: [{ itemId: 5371, name: 'Walnut Lumber', canBeHq: true }],
      plans: [plan],
      pricesAsOf: '2026-11-29T00:00:00.000Z',
      marketDataAsOf: null,
      computedAt: 123456,
      warnings: ['w'],
      selectedPlan: 0,
      resultStrategy: 'MANUAL',
      solverTruncated: true,
      dirty: false,
      stale: false,
      status: 'success',
    })
    first.usePlannerStore.getState().toggleBought('0')

    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')
    expect(raw.version).toBe(1)
    expect(raw.state.status).toBe('success')
    expect(raw.state).not.toHaveProperty('error')
    expect(raw.state).not.toHaveProperty('meta')
    expect(raw.state).not.toHaveProperty('isRefreshing')
    expect(raw.state).not.toHaveProperty('restored')

    const second = await loadStore()
    const restored = second.usePlannerStore.getState()
    expect(restored.targets).toHaveLength(1)
    expect(restored.targets[0]).toMatchObject({ itemId: 5371, name: 'Walnut Lumber' })
    expect(restored.homeWorldId).toBe(42)
    expect(restored.maxMoves).toBe(5)
    expect(restored.includeVendors).toBe(false)
    expect(restored.craftStrategy).toBe('MANUAL')
    expect(restored.manualChoices).toEqual({ 200: 'BUY', 300: 'CRAFT' })
    expect(restored.manualVariant).toBe('unit')
    expect(restored.plans).toEqual([plan])
    expect(restored.pricesAsOf).toBe('2026-11-29T00:00:00.000Z')
    expect(restored.computedAt).toBe(123456)
    expect(restored.warnings).toEqual(['w'])
    expect(restored.resultStrategy).toBe('MANUAL')
    expect(restored.solverTruncated).toBe(true)
    expect(restored.model).toEqual(model())
    expect(restored.pricingModel).toEqual(model())
    expect(restored.materialOptions).toEqual([
      { itemId: 5371, name: 'Walnut Lumber', canBeHq: true },
    ])
    expect(restored.bought).toEqual(['0'])
    expect(restored.status).toBe('success')
    expect(restored.restored).toBe(true)
    expect(restored.meta).toBeNull()
    expect(restored.metaLoading).toBe(false)
    expect(restored.isRefreshing).toBe(false)
    expect(restored.error).toBeNull()
    expect(restored.solverProgress).toBeNull()
    expect(restored.itemsUnavailable).toBeNull()
  })

  it('drops AUTO and invalid persisted manual choices', async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        state: {
          manualChoices: {
            200: 'BUY',
            300: 'CRAFT',
            400: 'AUTO',
            401: 'CRAFT',
            bad: 'BUY',
          },
          plans: [],
        },
        version: 1,
      }),
    )
    const { usePlannerStore } = await loadStore()

    expect(usePlannerStore.getState().manualChoices).toEqual({
      200: 'BUY',
      300: 'CRAFT',
      401: 'CRAFT',
    })
  })

  it('derives idle status when persisted without plans', async () => {
    const first = await loadStore()
    first.usePlannerStore.getState().addTarget(item)
    const second = await loadStore()

    expect(second.usePlannerStore.getState().status).toBe('idle')
    expect(second.usePlannerStore.getState().restored).toBe(false)
  })

  it('falls back to defaults for corrupt storage without crashing', async () => {
    localStorage.setItem(STORAGE_KEY, '{not valid json')
    const first = await loadStore()
    expect(first.usePlannerStore.getState().targets).toEqual([])
    expect(first.usePlannerStore.getState().status).toBe('idle')
    first.usePlannerStore.getState().addTarget(item)
    expect(first.usePlannerStore.getState().targets).toHaveLength(1)

    localStorage.setItem(STORAGE_KEY, JSON.stringify({ state: 'garbage', version: 1 }))
    const second = await loadStore()
    expect(second.usePlannerStore.getState().targets).toEqual([])
    expect(second.usePlannerStore.getState().plans).toEqual([])
    expect(second.usePlannerStore.getState().status).toBe('idle')
  })

  it('keeps in-memory updates working when storage.setItem throws', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })
    const { usePlannerStore } = await loadStore()

    expect(() => usePlannerStore.getState().addTarget(item)).not.toThrow()
    expect(usePlannerStore.getState().targets).toHaveLength(1)
    expect(() => usePlannerStore.getState().setQuantity(item.id, 3)).not.toThrow()
    expect(usePlannerStore.getState().targets[0].quantity).toBe(3)
  })

  it('marks dirty when loadMeta repairs a persisted home world or max moves', async () => {
    const { usePlannerStore, fetchMeta } = await loadStore()
    usePlannerStore.setState({
      homeWorldId: 999,
      maxMoves: 30,
      plans: [plan],
      status: 'success',
      dirty: false,
    })
    vi.mocked(fetchMeta).mockResolvedValue(meta)

    await usePlannerStore.getState().loadMeta()

    const state = usePlannerStore.getState()
    expect(state.meta).toEqual(meta)
    expect(state.homeWorldId).toBe(39)
    expect(state.maxMoves).toBe(20)
    expect(state.dirty).toBe(true)
  })

  it('clears restored when calculate starts', async () => {
    const first = await loadStore()
    first.usePlannerStore.getState().addTarget(item)
    first.usePlannerStore.setState({
      targets: first.usePlannerStore.getState().targets,
      plans: [plan],
      status: 'success',
    })
    const saved = localStorage.getItem(STORAGE_KEY)

    localStorage.setItem(STORAGE_KEY, saved ?? '')
    const second = await loadStore()
    expect(second.usePlannerStore.getState().restored).toBe(true)
    vi.mocked(second.fetchPlanModel).mockImplementation(
      (_body, signal) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError')),
          )
        }),
    )

    const pending = second.usePlannerStore.getState().calculate()
    expect(second.usePlannerStore.getState().restored).toBe(false)
    second.usePlannerStore.getState().cancelSolve()
    await pending
  })
})
