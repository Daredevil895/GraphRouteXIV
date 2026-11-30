import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fetchPlanModel } from '../api/client'
import type {
  ItemSummary,
  MetaResponse,
  PlanModelResponse,
  PlanOption,
} from '../api/types'
import { solveInWorker, type WorkerSolveResult } from '../solver/client'
import {
  buildPlanRequest,
  buildPricingRequest,
  DEFAULT_HOME_WORLD_ID,
  FALLBACK_MAX_TARGETS,
  usePlannerStore,
  type Target,
} from '../store/planner'

vi.mock('../api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/client')>()
  return { ...actual, fetchPlanModel: vi.fn() }
})

vi.mock('../solver/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../solver/client')>()
  return { ...actual, solveInWorker: vi.fn() }
})

const item: ItemSummary = {
  id: 5371,
  name: 'Walnut Lumber',
  iconId: 22456,
  iconUrl: '/api/v1/icons/22456.png',
  marketable: true,
  canBeHq: true,
}

const plan: PlanOption = {
  moves: 0,
  totalCost: 657,
  purchases: [],
  crafts: [],
  leftovers: [],
  worlds: ['Omega'],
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
  routeCost: {
    euWorld: 1,
    materiaWorld: 1,
    euBase: 1,
    materiaBase: 7,
    bothDiscount: 1,
  },
  dataCenters: [],
}

const manualTarget: Target = {
  itemId: 100,
  name: 'Target',
  iconUrl: '',
  quantity: 2,
  lock: 'AUTO',
  quality: 'NQ',
  canBeHq: true,
}

function manualModel(): PlanModelResponse {
  return {
    pricesAsOf: '2026-11-29T00:00:00.000Z',
    homeWorldId: 39,
    maxMoves: 8,
    worlds: [],
    items: [
      { itemId: 100, name: 'Target', canBeHq: true },
      { itemId: 200, name: 'Sub', canBeHq: true },
      { itemId: 300, name: 'Raw', canBeHq: true },
    ],
    demands: [],
    recipes: [
      {
        id: 1,
        resultItemId: 100,
        yield: 1,
        canHq: true,
        ingredients: [
          { itemId: 200, amount: 1 },
          { itemId: 300, amount: 1 },
        ],
      },
      { id: 2, resultItemId: 200, yield: 1, canHq: true, ingredients: [] },
      { id: 3, resultItemId: 300, yield: 1, canHq: true, ingredients: [] },
    ],
    lots: [],
    vendors: [],
    vendorPrices: {},
    warnings: [],
  }
}

const manualPlan: PlanOption = {
  moves: 0,
  totalCost: 100,
  purchases: [],
  crafts: [
    {
      itemId: 100,
      itemName: 'Target',
      recipeId: 1,
      hq: false,
      runs: 1,
      yield: 1,
      produced: 1,
      ingredients: [{ itemId: 200, itemName: 'Sub', amount: 1 }],
    },
  ],
  leftovers: [],
  worlds: ['Omega'],
}

beforeEach(() => {
  vi.clearAllMocks()
  usePlannerStore.setState({
    meta: null,
    targets: [],
    plans: [],
    pricesAsOf: null,
    warnings: [],
    selectedPlan: 0,
    status: 'idle',
    dirty: false,
    error: null,
    isRefreshing: false,
    maxMoves: 8,
    craftStrategy: 'AUTO',
    qualityOverrides: {},
    materialOptions: [],
    model: null,
    pricingModel: null,
    manualChoices: {},
    manualComparing: false,
    resultStrategy: null,
    solverTruncated: false,
    itemsUnavailable: null,
  })
})

describe('planner store targets', () => {
  it('adds a target once and clamps quantity to 1..999', () => {
    const store = usePlannerStore.getState()
    store.addTarget(item)
    store.addTarget(item)

    expect(usePlannerStore.getState().targets).toHaveLength(1)

    usePlannerStore.getState().setQuantity(item.id, 0)
    expect(usePlannerStore.getState().targets[0].quantity).toBe(1)

    usePlannerStore.getState().setQuantity(item.id, 5000)
    expect(usePlannerStore.getState().targets[0].quantity).toBe(999)
  })

  it('refuses to add non-marketable items', () => {
    usePlannerStore.getState().addTarget({ ...item, marketable: false })

    expect(usePlannerStore.getState().targets).toHaveLength(0)
  })

  it('stops at the meta target limit', () => {
    for (let index = 0; index < FALLBACK_MAX_TARGETS + 3; index += 1) {
      usePlannerStore.getState().addTarget({ ...item, id: item.id + index, name: `Item ${index}` })
    }

    expect(usePlannerStore.getState().targets).toHaveLength(FALLBACK_MAX_TARGETS)
  })

  it('uses the meta target limit', () => {
    usePlannerStore.setState({ meta })
    for (let index = 0; index < 5; index += 1) {
      usePlannerStore.getState().addTarget({ ...item, id: item.id + index, name: `Item ${index}` })
    }

    expect(usePlannerStore.getState().targets).toHaveLength(2)
  })

  it('stores quality and blocks HQ for non-HQ items', () => {
    usePlannerStore.getState().addTarget(item)
    expect(usePlannerStore.getState().targets[0]).toMatchObject({ quality: 'NQ', canBeHq: true })

    usePlannerStore.getState().setTargetQuality(item.id, 'HQ')
    expect(usePlannerStore.getState().targets[0].quality).toBe('HQ')

    usePlannerStore.setState({ targets: [] })
    usePlannerStore.getState().addTarget({ ...item, canBeHq: false })
    usePlannerStore.getState().setTargetQuality(item.id, 'HQ')
    expect(usePlannerStore.getState().targets[0].quality).toBe('NQ')
  })

  it('toggles HQ material overrides', () => {
    usePlannerStore.getState().setQualityOverride(item.id, true)
    expect(usePlannerStore.getState().qualityOverrides[item.id]).toBe('HQ')

    usePlannerStore.getState().setQualityOverride(item.id, false)
    expect(usePlannerStore.getState().qualityOverrides[item.id]).toBeUndefined()

    usePlannerStore.getState().setQualityOverride(item.id, true)
    usePlannerStore.getState().clearQualityOverrides()
    expect(usePlannerStore.getState().qualityOverrides).toEqual({})
  })

  it('clears an existing plan when the last target is removed', () => {
    usePlannerStore.setState({ plans: [plan], status: 'success', selectedPlan: 0 })
    usePlannerStore.getState().addTarget(item)
    usePlannerStore.getState().removeTarget(item.id)

    const state = usePlannerStore.getState()
    expect(state.targets).toHaveLength(0)
    expect(state.plans).toHaveLength(0)
    expect(state.status).toBe('idle')
    expect(state.selectedPlan).toBe(0)
  })
})

describe('planner store manual choices', () => {
  it('keeps manual choices by itemId and clears them when targets change', () => {
    usePlannerStore.getState().setManualChoice(200, 'BUY')
    expect(usePlannerStore.getState().manualChoices[200]).toBe('BUY')

    usePlannerStore.getState().setManualChoice(300, 'CRAFT')
    expect(usePlannerStore.getState().manualChoices[300]).toBe('CRAFT')

    usePlannerStore.getState().addTarget(item)
    expect(usePlannerStore.getState().manualChoices).toEqual({})
  })

  it('sends AUTO for MANUAL and merges choices into locks', () => {
    const request = buildPlanRequest({
      homeWorldId: 39,
      targets: [{ ...manualTarget, lock: 'CRAFT' }],
      maxMoves: 8,
      includeVendors: true,
      craftStrategy: 'MANUAL',
      manualChoices: { 200: 'BUY', 300: 'CRAFT', 100: 'BUY' },
      qualityOverrides: {},
      model: manualModel(),
      plan: manualPlan,
    })

    expect(request.craftStrategy).toBe('AUTO')
    // The target lock wins over a stray manual choice for the same itemId.
    expect(request.locks).toEqual({ 100: 'CRAFT', 200: 'BUY', 300: 'CRAFT' })
  })

  it('keeps a shared ingredient BUY when two CRAFT targets share it', () => {
    // Owner's manual scenario: targets A (100) and B (101) are both craft-locked
    // and share the same direct craftable ingredients C (200) and D (300).
    const base = manualModel()
    const model: PlanModelResponse = {
      ...base,
      items: [...base.items, { itemId: 101, name: 'Other Target', canBeHq: true }],
      recipes: [
        ...base.recipes,
        {
          id: 4,
          resultItemId: 101,
          yield: 1,
          canHq: true,
          ingredients: [
            { itemId: 200, amount: 1 },
            { itemId: 300, amount: 1 },
          ],
        },
      ],
    }
    const targets: Target[] = [
      { ...manualTarget, lock: 'CRAFT' },
      { ...manualTarget, itemId: 101, name: 'Other Target', lock: 'CRAFT' },
    ]

    const request = buildPlanRequest({
      homeWorldId: 39,
      targets,
      maxMoves: 8,
      includeVendors: true,
      craftStrategy: 'MANUAL',
      manualChoices: { 200: 'BUY', 300: 'BUY' },
      qualityOverrides: {},
      model,
      plan: manualPlan,
    })

    // The server has no MANUAL enum: the strategy downgrades to AUTO.
    expect(request.craftStrategy).toBe('AUTO')
    expect(request.locks).toEqual({ 100: 'CRAFT', 101: 'CRAFT', 200: 'BUY', 300: 'BUY' })
    // The shared ingredient keeps its manual choice instead of a target lock.
    expect(request.locks?.['200']).toBe('BUY')
    expect(request.locks?.['300']).toBe('BUY')
    expect(request.locks?.['100']).toBe('CRAFT')
    expect(request.locks?.['101']).toBe('CRAFT')
  })

  it('requests pricing without locks while the solve keeps manual locks', () => {
    const target = { ...manualTarget, lock: 'CRAFT' as const }
    const pricing = buildPricingRequest({
      homeWorldId: 39,
      targets: [target],
      maxMoves: 8,
      includeVendors: true,
      qualityOverrides: {},
    })
    const solve = buildPlanRequest({
      homeWorldId: 39,
      targets: [target],
      maxMoves: 8,
      includeVendors: true,
      craftStrategy: 'MANUAL',
      manualChoices: { 200: 'CRAFT' },
      qualityOverrides: {},
      model: manualModel(),
      plan: manualPlan,
    })

    expect(pricing.locks).toEqual({})
    expect(pricing.craftStrategy).toBe('AUTO')

    expect(solve.craftStrategy).toBe('AUTO')
    expect(solve.locks).toEqual({ 100: 'CRAFT', 200: 'CRAFT' })
  })

  it('drops manual choices for items excluded by a bought target', () => {
    const request = buildPlanRequest({
      homeWorldId: 39,
      targets: [{ ...manualTarget, lock: 'BUY' }],
      maxMoves: 8,
      includeVendors: true,
      craftStrategy: 'MANUAL',
      manualChoices: { 200: 'CRAFT', 300: 'BUY' },
      qualityOverrides: {},
      model: manualModel(),
      plan: manualPlan,
    })

    expect(request.locks).toEqual({ 100: 'BUY' })
    expect(request.locks?.['200']).toBeUndefined()
    expect(request.locks?.['300']).toBeUndefined()
  })

  it('refuses a second comparison while one is running and clears the flag', async () => {
    const model = manualModel()
    vi.mocked(fetchPlanModel).mockResolvedValue(model)
    vi.mocked(solveInWorker).mockResolvedValue({
      plans: [manualPlan],
      truncated: false,
      cancelled: false,
      elapsedMs: 0,
      pricesAsOf: model.pricesAsOf,
      warnings: [],
    } satisfies WorkerSolveResult)

    usePlannerStore.setState({
      model,
      plans: [manualPlan],
      targets: [{ ...manualTarget }],
      craftStrategy: 'MANUAL',
      status: 'success',
    })

    const store = usePlannerStore.getState()
    const first = store.compareManual(manualTarget.itemId, false)
    const second = await store.compareManual(manualTarget.itemId, false)

    expect(second).toEqual({ buy: null, craft: null, error: 'busy' })

    const result = await first
    expect(result.buy).toBe(manualPlan.totalCost)
    expect(usePlannerStore.getState().manualComparing).toBe(false)
  })

  it('reports a partial comparison failure but keeps the successful side', async () => {
    const model = manualModel()
    vi.mocked(fetchPlanModel).mockResolvedValue(model)
    vi.mocked(solveInWorker)
      .mockResolvedValueOnce({
        plans: [manualPlan],
        truncated: false,
        cancelled: false,
        elapsedMs: 0,
        pricesAsOf: model.pricesAsOf,
        warnings: [],
      } satisfies WorkerSolveResult)
      .mockRejectedValueOnce(new Error('boom'))

    usePlannerStore.setState({
      model,
      plans: [manualPlan],
      targets: [{ ...manualTarget }],
      craftStrategy: 'MANUAL',
      status: 'success',
    })

    const result = await usePlannerStore
      .getState()
      .compareManual(manualTarget.itemId, false)

    expect(result.buy).toBe(manualPlan.totalCost)
    expect(result.craft).toBeNull()
    expect(result.error).toBe('boom')
    expect(usePlannerStore.getState().manualComparing).toBe(false)
  })

  it('keeps the feasible side when the other scenario is infeasible', async () => {
    const model = manualModel()
    vi.mocked(fetchPlanModel).mockResolvedValue(model)
    vi.mocked(solveInWorker)
      .mockResolvedValueOnce({
        plans: [manualPlan],
        truncated: false,
        cancelled: false,
        elapsedMs: 0,
        pricesAsOf: model.pricesAsOf,
        warnings: [],
      } satisfies WorkerSolveResult)
      .mockResolvedValueOnce({
        plans: [],
        truncated: false,
        cancelled: false,
        elapsedMs: 0,
        pricesAsOf: model.pricesAsOf,
        warnings: [],
      } satisfies WorkerSolveResult)

    usePlannerStore.setState({
      model,
      plans: [manualPlan],
      targets: [{ ...manualTarget }],
      craftStrategy: 'MANUAL',
      status: 'success',
    })

    const result = await usePlannerStore
      .getState()
      .compareManual(manualTarget.itemId, false)

    expect(result.buy).toBe(manualPlan.totalCost)
    expect(result.craft).toBeNull()
    expect(result.error).toBeUndefined()
    expect(usePlannerStore.getState().manualComparing).toBe(false)
  })

  it('reports infeasible only when every scenario is infeasible', async () => {
    const model = manualModel()
    const infeasible: WorkerSolveResult = {
      plans: [],
      truncated: false,
      cancelled: false,
      elapsedMs: 0,
      pricesAsOf: model.pricesAsOf,
      warnings: [],
    }
    vi.mocked(fetchPlanModel).mockResolvedValue(model)
    vi.mocked(solveInWorker).mockResolvedValue(infeasible)

    usePlannerStore.setState({
      model,
      plans: [manualPlan],
      targets: [{ ...manualTarget }],
      craftStrategy: 'MANUAL',
      status: 'success',
    })

    const result = await usePlannerStore
      .getState()
      .compareManual(manualTarget.itemId, false)

    expect(result.buy).toBeNull()
    expect(result.craft).toBeNull()
    expect(result.error).toBe('infeasible')
    expect(usePlannerStore.getState().manualComparing).toBe(false)
  })

  it('reports a technical failure and clears the busy flag', async () => {
    const model = manualModel()
    vi.mocked(fetchPlanModel).mockRejectedValue(new Error('network down'))

    usePlannerStore.setState({
      model,
      plans: [manualPlan],
      targets: [{ ...manualTarget }],
      craftStrategy: 'MANUAL',
      status: 'success',
    })

    const result = await usePlannerStore
      .getState()
      .compareManual(manualTarget.itemId, false)

    expect(result).toEqual({ buy: null, craft: null, error: 'network down' })
    expect(solveInWorker).not.toHaveBeenCalled()
    expect(usePlannerStore.getState().manualComparing).toBe(false)
  })

  it('does not schedule any recalculation when a quality override changes', () => {
    const model = manualModel()
    usePlannerStore.setState({
      model,
      pricingModel: model,
      plans: [manualPlan],
      targets: [{ ...manualTarget }],
      craftStrategy: 'MANUAL',
      status: 'success',
      qualityOverrides: {},
    })

    usePlannerStore.getState().setQualityOverride(200, true)

    expect(solveInWorker).not.toHaveBeenCalled()
    expect(fetchPlanModel).not.toHaveBeenCalled()
    expect(usePlannerStore.getState().qualityOverrides[200]).toBe('HQ')
    expect(usePlannerStore.getState().dirty).toBe(true)
  })
})

describe('planner store explicit recalculation', () => {
  const solved: WorkerSolveResult = {
    plans: [manualPlan],
    truncated: false,
    cancelled: false,
    elapsedMs: 0,
    pricesAsOf: manualModel().pricesAsOf,
    warnings: [],
  }

  it('neither solves nor fetches when manual inputs change', () => {
    const model = manualModel()
    usePlannerStore.setState({
      model,
      plans: [manualPlan],
      targets: [{ ...manualTarget }],
      craftStrategy: 'MANUAL',
      status: 'success',
    })

    const store = usePlannerStore.getState()
    store.setManualChoice(200, 'BUY')
    store.setLock(manualTarget.itemId, 'CRAFT')
    store.setTargetQuality(manualTarget.itemId, 'HQ')
    store.setQuantity(manualTarget.itemId, 5)
    store.setManualChoice(200, 'CRAFT')
    store.clearManualChoices()
    store.setQualityOverride(200, true)
    store.clearQualityOverrides()

    expect(solveInWorker).not.toHaveBeenCalled()
    expect(fetchPlanModel).not.toHaveBeenCalled()
    expect(usePlannerStore.getState().dirty).toBe(true)
    expect(usePlannerStore.getState().targets[0]).toMatchObject({
      quantity: 5,
      quality: 'HQ',
      lock: 'CRAFT',
    })
  })

  it('clears pricingModel when quantity, home world, max moves or vendors change', () => {
    const model = manualModel()
    usePlannerStore.setState({
      model,
      pricingModel: model,
      plans: [manualPlan],
      targets: [{ ...manualTarget }],
      craftStrategy: 'MANUAL',
      status: 'success',
      maxMoves: 8,
      includeVendors: true,
    })

    const store = usePlannerStore.getState()

    usePlannerStore.setState({ pricingModel: model })
    store.setQuantity(manualTarget.itemId, 3)
    expect(usePlannerStore.getState().pricingModel).toBeNull()

    usePlannerStore.setState({ pricingModel: model })
    store.setHomeWorld(42)
    expect(usePlannerStore.getState().pricingModel).toBeNull()
    expect(usePlannerStore.getState().homeWorldId).toBe(42)

    usePlannerStore.setState({ pricingModel: model })
    store.setMaxMoves(4)
    expect(usePlannerStore.getState().pricingModel).toBeNull()
    expect(usePlannerStore.getState().maxMoves).toBe(4)

    usePlannerStore.setState({ pricingModel: model })
    store.setIncludeVendors(false)
    expect(usePlannerStore.getState().pricingModel).toBeNull()
    expect(usePlannerStore.getState().includeVendors).toBe(false)

    // Manual choice/lock toggles do not change prices, so pricing survives.
    usePlannerStore.setState({ pricingModel: model })
    store.setLock(manualTarget.itemId, 'CRAFT')
    store.setManualChoice(200, 'BUY')
    expect(usePlannerStore.getState().pricingModel).toBe(model)

    expect(fetchPlanModel).not.toHaveBeenCalled()
    expect(solveInWorker).not.toHaveBeenCalled()
    expect(usePlannerStore.getState().dirty).toBe(true)

    // Restore settings the other tests assume.
    usePlannerStore.setState({ homeWorldId: DEFAULT_HOME_WORLD_ID, includeVendors: true })
  })

  it('fetches the model and runs the solver only on an explicit calculate()', async () => {
    const model = manualModel()
    vi.mocked(fetchPlanModel).mockResolvedValue(model)
    vi.mocked(solveInWorker).mockResolvedValue(solved)

    usePlannerStore.setState({
      targets: [{ ...manualTarget }],
      plans: [],
      craftStrategy: 'AUTO',
      status: 'idle',
      dirty: false,
    })

    await usePlannerStore.getState().calculate()

    expect(fetchPlanModel).toHaveBeenCalledTimes(1)
    expect(solveInWorker).toHaveBeenCalledTimes(1)
    expect(usePlannerStore.getState().plans).toEqual([manualPlan])
    expect(usePlannerStore.getState().dirty).toBe(false)
    expect(usePlannerStore.getState().pricingModel).toBeNull()
  })

  it('flags a truncated solve and keeps the flag on a cache hit', async () => {
    const model = manualModel()
    vi.mocked(fetchPlanModel).mockResolvedValue(model)
    vi.mocked(solveInWorker).mockResolvedValue({ ...solved, truncated: true })

    usePlannerStore.setState({
      targets: [{ ...manualTarget }],
      plans: [],
      craftStrategy: 'AUTO',
      status: 'idle',
      maxMoves: 11,
    })

    await usePlannerStore.getState().calculate()
    expect(usePlannerStore.getState().solverTruncated).toBe(true)

    // Same request and prices: the cached result keeps its flag, no second solve.
    await usePlannerStore.getState().calculate()
    expect(solveInWorker).toHaveBeenCalledTimes(1)
    expect(usePlannerStore.getState().solverTruncated).toBe(true)
  })

  it('clears the truncation flag on a normal outcome', async () => {
    const model = manualModel()
    vi.mocked(fetchPlanModel).mockResolvedValue(model)
    vi.mocked(solveInWorker).mockResolvedValue(solved)

    usePlannerStore.setState({
      solverTruncated: true,
      targets: [{ ...manualTarget }],
      plans: [],
      craftStrategy: 'AUTO',
      status: 'idle',
      maxMoves: 12,
    })

    await usePlannerStore.getState().calculate()
    expect(usePlannerStore.getState().solverTruncated).toBe(false)
  })

  it('seeds MANUAL locks and fetches unlocked pricing once on entry, restores them on leave', async () => {
    const model = manualModel()
    vi.mocked(fetchPlanModel).mockResolvedValue(model)

    usePlannerStore.setState({
      model,
      plans: [manualPlan],
      targets: [{ ...manualTarget, lock: 'AUTO' }],
      craftStrategy: 'AUTO',
      status: 'success',
    })

    usePlannerStore.getState().setCraftStrategy('MANUAL')

    // Entering MANUAL is a user action: one pricing fetch, no plan solve.
    expect(fetchPlanModel).toHaveBeenCalledTimes(1)
    expect(solveInWorker).not.toHaveBeenCalled()
    const pricingBody = vi.mocked(fetchPlanModel).mock.calls[0][0]
    expect(pricingBody.locks).toEqual({})
    expect(pricingBody.craftStrategy).toBe('AUTO')
    expect(pricingBody.refresh).toBe(false)
    expect(usePlannerStore.getState().targets[0].lock).toBe('CRAFT')

    await vi.waitFor(() => {
      expect(usePlannerStore.getState().pricingModel).toBe(model)
    })

    usePlannerStore.getState().setCraftStrategy('AUTO')

    expect(usePlannerStore.getState().targets[0].lock).toBe('AUTO')
    expect(usePlannerStore.getState().pricingModel).toBeNull()
    expect(fetchPlanModel).toHaveBeenCalledTimes(1)
    expect(solveInWorker).not.toHaveBeenCalled()
  })

  it('ignores a pricing response that arrives after leaving MANUAL', async () => {
    const model = manualModel()
    let resolvePricing: (value: PlanModelResponse) => void = () => {}
    vi.mocked(fetchPlanModel).mockImplementation(
      () =>
        new Promise<PlanModelResponse>((resolve) => {
          resolvePricing = resolve
        }),
    )

    usePlannerStore.setState({
      model,
      plans: [manualPlan],
      targets: [{ ...manualTarget, lock: 'AUTO' }],
      craftStrategy: 'AUTO',
      status: 'success',
    })

    usePlannerStore.getState().setCraftStrategy('MANUAL')
    expect(fetchPlanModel).toHaveBeenCalledTimes(1)
    expect(usePlannerStore.getState().pricingModel).toBeNull()

    usePlannerStore.getState().setCraftStrategy('AUTO')
    expect(usePlannerStore.getState().pricingModel).toBeNull()

    resolvePricing(model)
    await Promise.resolve()
    await Promise.resolve()

    expect(usePlannerStore.getState().pricingModel).toBeNull()
    expect(usePlannerStore.getState().craftStrategy).toBe('AUTO')
  })

  it('refreshes manual pricing again after an explicit calculate without forcing a refresh', async () => {
    const model = manualModel()
    vi.mocked(fetchPlanModel).mockResolvedValue(model)
    vi.mocked(solveInWorker).mockResolvedValue(solved)

    usePlannerStore.setState({
      targets: [{ ...manualTarget, lock: 'CRAFT' }],
      plans: [],
      craftStrategy: 'MANUAL',
      status: 'idle',
      dirty: false,
      maxMoves: 3,
      pricingModel: model,
    })

    // A demand change drops the stale pricing model without refetching.
    usePlannerStore.getState().setQuantity(manualTarget.itemId, 4)
    expect(usePlannerStore.getState().pricingModel).toBeNull()
    expect(fetchPlanModel).not.toHaveBeenCalled()
    expect(solveInWorker).not.toHaveBeenCalled()

    await usePlannerStore.getState().calculate()

    expect(solveInWorker).toHaveBeenCalledTimes(1)
    expect(fetchPlanModel).toHaveBeenCalledTimes(2)
    const [solveBody, pricingBody] = vi
      .mocked(fetchPlanModel)
      .mock.calls.map(([body]) => body)
    expect(solveBody.locks).toEqual({ 100: 'CRAFT' })
    expect(solveBody.refresh).toBe(false)
    expect(pricingBody.locks).toEqual({})
    expect(pricingBody.craftStrategy).toBe('AUTO')
    expect(pricingBody.refresh).toBe(false)
    expect(usePlannerStore.getState().plans).toEqual([manualPlan])

    await vi.waitFor(() => {
      expect(usePlannerStore.getState().pricingModel).toBe(model)
    })
  })
})

describe('planner store MANUAL seeding after calculate', () => {
  const craftedSubPlan: PlanOption = {
    ...manualPlan,
    crafts: [
      ...manualPlan.crafts,
      {
        itemId: 200,
        itemName: 'Sub',
        recipeId: 2,
        hq: false,
        runs: 1,
        yield: 1,
        produced: 1,
        ingredients: [],
      },
      {
        itemId: 300,
        itemName: 'Raw',
        recipeId: 3,
        hq: false,
        runs: 1,
        yield: 1,
        produced: 1,
        ingredients: [],
      },
    ],
  }

  const purchasedSubPlan: PlanOption = {
    ...manualPlan,
    purchases: [
      {
        worldId: 39,
        world: 'Omega',
        itemId: 200,
        itemName: 'Sub',
        quantity: 1,
        unitPrice: 5,
        lineTotal: 5,
        tax: 0,
        totalWithTax: 5,
        hq: false,
        vendor: null,
      },
      {
        worldId: 39,
        world: 'Omega',
        itemId: 300,
        itemName: 'Raw',
        quantity: 1,
        unitPrice: 5,
        lineTotal: 5,
        tax: 0,
        totalWithTax: 5,
        hq: false,
        vendor: null,
      },
    ],
  }

  const purchasedTargetPlan: PlanOption = {
    ...manualPlan,
    crafts: [],
    purchases: [
      {
        worldId: 39,
        world: 'Omega',
        itemId: 100,
        itemName: 'Target',
        quantity: 1,
        unitPrice: 50,
        lineTotal: 50,
        tax: 0,
        totalWithTax: 50,
        hq: false,
        vendor: null,
      },
    ],
  }

  function solveResult(plans: PlanOption[]): WorkerSolveResult {
    return {
      plans,
      truncated: false,
      cancelled: false,
      elapsedMs: 0,
      pricesAsOf: manualModel().pricesAsOf,
      warnings: [],
    }
  }

  it('seeds target locks and subcraft choices from the returned plan', async () => {
    const model = manualModel()
    vi.mocked(fetchPlanModel).mockResolvedValue(model)
    vi.mocked(solveInWorker).mockResolvedValue(solveResult([craftedSubPlan]))

    usePlannerStore.setState({
      targets: [{ ...manualTarget, lock: 'AUTO' }],
      plans: [],
      craftStrategy: 'MANUAL',
      status: 'idle',
      maxMoves: 5,
      manualChoices: { 300: 'BUY' },
    })

    await usePlannerStore.getState().calculate()

    const state = usePlannerStore.getState()
    expect(state.plans).toEqual([craftedSubPlan])
    // The AUTO target gets its lock from the plan.
    expect(state.targets[0].lock).toBe('CRAFT')
    // 200 is seeded from the plan; the explicit 300 choice is preserved.
    expect(state.manualChoices).toEqual({ 200: 'CRAFT', 300: 'BUY' })
    expect(solveInWorker).toHaveBeenCalledTimes(1)
  })

  it('keeps the seeded choices when the selected Pareto plan changes', async () => {
    const model = manualModel()
    vi.mocked(fetchPlanModel).mockResolvedValue(model)
    vi.mocked(solveInWorker).mockResolvedValue(
      solveResult([craftedSubPlan, purchasedSubPlan]),
    )

    usePlannerStore.setState({
      targets: [{ ...manualTarget, lock: 'AUTO' }],
      plans: [],
      craftStrategy: 'MANUAL',
      status: 'idle',
      maxMoves: 6,
      manualChoices: {},
    })

    await usePlannerStore.getState().calculate()

    const seededChoices = usePlannerStore.getState().manualChoices
    const seededLock = usePlannerStore.getState().targets[0].lock
    expect(seededChoices).toEqual({ 200: 'CRAFT', 300: 'CRAFT' })
    expect(seededLock).toBe('CRAFT')

    usePlannerStore.getState().selectPlan(1)

    expect(usePlannerStore.getState().selectedPlan).toBe(1)
    expect(usePlannerStore.getState().manualChoices).toEqual(seededChoices)
    expect(usePlannerStore.getState().targets[0].lock).toBe(seededLock)
  })

  it('never overwrites an explicit target lock with the plan seed', async () => {
    const model = manualModel()
    vi.mocked(fetchPlanModel).mockResolvedValue(model)
    vi.mocked(solveInWorker).mockResolvedValue(solveResult([craftedSubPlan]))

    usePlannerStore.setState({
      targets: [{ ...manualTarget, lock: 'BUY' }],
      plans: [],
      craftStrategy: 'MANUAL',
      status: 'idle',
      maxMoves: 7,
      manualChoices: {},
    })

    await usePlannerStore.getState().calculate()

    // The plan crafts 100, but the explicit BUY lock must survive.
    expect(usePlannerStore.getState().targets[0].lock).toBe('BUY')
  })

  it('keeps an explicit CRAFT lock when the plan buys the target', async () => {
    const model = manualModel()
    vi.mocked(fetchPlanModel).mockResolvedValue(model)
    vi.mocked(solveInWorker).mockResolvedValue(solveResult([purchasedTargetPlan]))

    usePlannerStore.setState({
      targets: [{ ...manualTarget, lock: 'CRAFT' }],
      plans: [],
      craftStrategy: 'MANUAL',
      status: 'idle',
      maxMoves: 9,
      manualChoices: {},
    })

    await usePlannerStore.getState().calculate()

    // The plan buys 100, but the explicit CRAFT lock must survive.
    expect(usePlannerStore.getState().targets[0].lock).toBe('CRAFT')
  })
})