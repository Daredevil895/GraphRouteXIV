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
  FALLBACK_MAX_MOVES,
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
    maxMoves: 30,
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
    restored: false,
    bought: [],
    error: null,
    isRefreshing: false,
    maxMoves: 8,
    craftStrategy: 'AUTO',
    qualityOverrides: {},
    materialOptions: [],
    model: null,
    pricingModel: null,
    manualChoices: {},
    manualVariant: 'optimal',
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

  it('clamps max moves to 30 instead of 20', () => {
    expect(FALLBACK_MAX_MOVES).toBe(30)

    usePlannerStore.getState().setMaxMoves(31)
    expect(usePlannerStore.getState().maxMoves).toBe(30)
    usePlannerStore.getState().setMaxMoves(30)
    expect(usePlannerStore.getState().maxMoves).toBe(30)

    usePlannerStore.setState({ meta })
    usePlannerStore.getState().setMaxMoves(31)
    expect(usePlannerStore.getState().maxMoves).toBe(30)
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

describe('planner store bought checklist', () => {
  it('toggles and clears bought keys', () => {
    usePlannerStore.getState().toggleBought('0')
    usePlannerStore.getState().toggleBought('2')
    expect(usePlannerStore.getState().bought).toEqual(['0', '2'])

    usePlannerStore.getState().toggleBought('0')
    expect(usePlannerStore.getState().bought).toEqual(['2'])

    usePlannerStore.getState().clearBought()
    expect(usePlannerStore.getState().bought).toEqual([])
  })

  it('clears the checklist when switching plans', () => {
    usePlannerStore.setState({ plans: [plan, manualPlan], selectedPlan: 0, status: 'success' })
    usePlannerStore.getState().toggleBought('0')
    usePlannerStore.getState().selectPlan(1)

    expect(usePlannerStore.getState().selectedPlan).toBe(1)
    expect(usePlannerStore.getState().bought).toEqual([])
  })

  it('clears the checklist when the last target is removed', () => {
    usePlannerStore.setState({
      targets: [{ ...manualTarget }],
      plans: [plan],
      status: 'success',
    })
    usePlannerStore.getState().toggleBought('0')
    usePlannerStore.getState().removeTarget(manualTarget.itemId)

    expect(usePlannerStore.getState().bought).toEqual([])
  })

  it('clears the checklist on a successful recalculation', async () => {
    const model = manualModel()
    vi.mocked(fetchPlanModel).mockResolvedValue(model)
    vi.mocked(solveInWorker).mockResolvedValue({
      plans: [manualPlan],
      truncated: false,
      cancelled: false,
      elapsedMs: 0,
      pricesAsOf: model.pricesAsOf,
      warnings: [],
    })
    usePlannerStore.setState({
      targets: [{ ...manualTarget }],
      plans: [plan],
      status: 'success',
      maxMoves: 21,
    })
    usePlannerStore.getState().toggleBought('0')
    await usePlannerStore.getState().calculate()

    expect(usePlannerStore.getState().status).toBe('success')
    expect(usePlannerStore.getState().bought).toEqual([])
  })
})

describe('planner store manual choices', () => {
  it('keeps manual choices by itemId and preserves them when targets are added', () => {
    usePlannerStore.getState().setManualChoice(200, 'BUY')
    expect(usePlannerStore.getState().manualChoices[200]).toBe('BUY')

    usePlannerStore.getState().setManualChoice(300, 'CRAFT')
    expect(usePlannerStore.getState().manualChoices[300]).toBe('CRAFT')

    usePlannerStore.getState().setManualChoice(300, 'AUTO')
    expect(usePlannerStore.getState().manualChoices).toEqual({ 200: 'BUY' })

    usePlannerStore.getState().addTarget(item)
    expect(usePlannerStore.getState().manualChoices).toEqual({ 200: 'BUY' })
  })

  it('keeps choices for remaining targets and clears them with the last target', () => {
    usePlannerStore.setState({
      targets: [{ ...manualTarget }, { ...manualTarget, itemId: 101, name: 'Other' }],
      manualChoices: { 200: 'BUY', 300: 'CRAFT' },
      model: manualModel(),
      pricingModel: manualModel(),
    })

    usePlannerStore.getState().removeTarget(100)
    let state = usePlannerStore.getState()
    expect(state.targets.map((target) => target.itemId)).toEqual([101])
    expect(state.manualChoices).toEqual({ 200: 'BUY', 300: 'CRAFT' })
    expect(state.model).toBeNull()
    expect(state.pricingModel).toBeNull()

    usePlannerStore.getState().removeTarget(101)
    state = usePlannerStore.getState()
    expect(state.targets).toEqual([])
    expect(state.manualChoices).toEqual({})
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
    })

    expect(pricing.locks).toEqual({})
    expect(pricing.craftStrategy).toBe('AUTO')

    expect(solve.craftStrategy).toBe('AUTO')
    expect(solve.locks).toEqual({ 100: 'CRAFT', 200: 'CRAFT' })
  })

  it('keeps reachable choices below a BUY target from the full tree', () => {
    const request = buildPlanRequest({
      homeWorldId: 39,
      targets: [{ ...manualTarget, lock: 'BUY' }],
      maxMoves: 8,
      includeVendors: true,
      craftStrategy: 'MANUAL',
      manualChoices: { 200: 'CRAFT', 300: 'BUY' },
      qualityOverrides: {},
      model: manualModel(),
    })

    expect(request.locks).toEqual({ 100: 'BUY', 200: 'CRAFT', 300: 'BUY' })
  })

  it('builds recursive locks from the full model and ignores stale or impossible choices', () => {
    const base = manualModel()
    const model: PlanModelResponse = {
      ...base,
      items: [
        ...base.items,
        { itemId: 400, name: 'Deep', canBeHq: true },
        { itemId: 500, name: 'Raw Deep', canBeHq: true },
      ],
      recipes: [
        base.recipes[0],
        {
          id: 4,
          resultItemId: 200,
          yield: 1,
          canHq: true,
          ingredients: [{ itemId: 400, amount: 1 }],
        },
        base.recipes[2],
        {
          id: 5,
          resultItemId: 400,
          yield: 1,
          canHq: true,
          ingredients: [{ itemId: 500, amount: 1 }],
        },
      ],
    }
    const request = buildPlanRequest({
      homeWorldId: 39,
      targets: [{ ...manualTarget, lock: 'CRAFT' }],
      maxMoves: 8,
      includeVendors: true,
      craftStrategy: 'MANUAL',
      manualChoices: {
        100: 'BUY',
        200: 'CRAFT',
        400: 'BUY',
        500: 'CRAFT',
        999: 'CRAFT',
      },
      qualityOverrides: {},
      model,
    })

    // Target lock wins, level 3+ choices are reachable, raw/stale CRAFT skipped.
    expect(request.locks).toEqual({ 100: 'CRAFT', 200: 'CRAFT', 400: 'BUY' })
  })

  it('skips a CRAFT choice when an HQ occurrence has no HQ-capable recipe', () => {
    const model: PlanModelResponse = {
      ...manualModel(),
      items: [...manualModel().items, { itemId: 600, name: 'No HQ Sub', canBeHq: true }],
      recipes: [
        {
          id: 4,
          resultItemId: 100,
          yield: 1,
          canHq: true,
          ingredients: [{ itemId: 600, amount: 1 }],
        },
        { id: 5, resultItemId: 600, yield: 1, canHq: false, ingredients: [] },
      ],
    }
    const request = buildPlanRequest({
      homeWorldId: 39,
      targets: [{ ...manualTarget, lock: 'CRAFT' }],
      maxMoves: 8,
      includeVendors: true,
      craftStrategy: 'MANUAL',
      manualChoices: { 600: 'CRAFT' },
      qualityOverrides: { 600: 'HQ' },
      model,
    })

    expect(request.locks).toEqual({ 100: 'CRAFT' })
  })

  it('sends non-AUTO choices with target locks winning when the model is missing', () => {
    const request = buildPlanRequest({
      homeWorldId: 39,
      targets: [{ ...manualTarget, lock: 'CRAFT' }],
      maxMoves: 8,
      includeVendors: true,
      craftStrategy: 'MANUAL',
      manualChoices: { 200: 'BUY', 300: 'CRAFT', 100: 'BUY', 400: 'AUTO' },
      qualityOverrides: {},
      model: null,
    })

    expect(request.craftStrategy).toBe('AUTO')
    expect(request.locks).toEqual({ 100: 'CRAFT', 200: 'BUY', 300: 'CRAFT' })
  })

  it('keeps a BUY lock for a direct ingredient pruned from the model', () => {
    const base = manualModel()
    // After a BUY-locked solve the server prunes recipes of buy-only items.
    const model: PlanModelResponse = {
      ...base,
      recipes: base.recipes.filter((recipe) => recipe.resultItemId === 100),
    }

    const request = buildPlanRequest({
      homeWorldId: 39,
      targets: [{ ...manualTarget, lock: 'CRAFT' }],
      maxMoves: 8,
      includeVendors: true,
      craftStrategy: 'MANUAL',
      manualChoices: { 200: 'BUY' },
      qualityOverrides: {},
      model,
    })

    expect(model.recipes.some((recipe) => recipe.resultItemId === 200)).toBe(false)
    expect(request.locks).toEqual({ 100: 'CRAFT', 200: 'BUY' })
  })

  it('stores the manual price variant as UI-only state', () => {
    usePlannerStore.setState({
      plans: [manualPlan],
      targets: [{ ...manualTarget }],
      craftStrategy: 'MANUAL',
      status: 'success',
      dirty: false,
    })

    expect(usePlannerStore.getState().manualVariant).toBe('optimal')
    usePlannerStore.getState().setManualVariant('unit')
    expect(usePlannerStore.getState().manualVariant).toBe('unit')
    expect(usePlannerStore.getState().dirty).toBe(false)
    expect(solveInWorker).not.toHaveBeenCalled()
    expect(fetchPlanModel).not.toHaveBeenCalled()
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

  it('keeps pricingModel when quantity, quality, max moves, vendors or quality overrides change', () => {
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
      qualityOverrides: {},
    })

    const store = usePlannerStore.getState()

    store.setQuantity(manualTarget.itemId, 3)
    expect(usePlannerStore.getState().targets[0].quantity).toBe(3)
    expect(usePlannerStore.getState().pricingModel).toBe(model)

    store.setTargetQuality(manualTarget.itemId, 'HQ')
    expect(usePlannerStore.getState().targets[0].quality).toBe('HQ')
    expect(usePlannerStore.getState().pricingModel).toBe(model)

    store.setMaxMoves(4)
    expect(usePlannerStore.getState().maxMoves).toBe(4)
    expect(usePlannerStore.getState().pricingModel).toBe(model)

    store.setIncludeVendors(false)
    expect(usePlannerStore.getState().includeVendors).toBe(false)
    expect(usePlannerStore.getState().pricingModel).toBe(model)

    store.setQualityOverride(200, true)
    expect(usePlannerStore.getState().qualityOverrides[200]).toBe('HQ')
    expect(usePlannerStore.getState().pricingModel).toBe(model)

    store.clearQualityOverrides()
    expect(usePlannerStore.getState().qualityOverrides).toEqual({})
    expect(usePlannerStore.getState().pricingModel).toBe(model)

    // Manual choice/lock toggles do not change prices either.
    store.setLock(manualTarget.itemId, 'CRAFT')
    store.setManualChoice(200, 'BUY')
    expect(usePlannerStore.getState().pricingModel).toBe(model)

    expect(fetchPlanModel).not.toHaveBeenCalled()
    expect(solveInWorker).not.toHaveBeenCalled()
    expect(usePlannerStore.getState().dirty).toBe(true)

    // Restore settings the other tests assume.
    usePlannerStore.setState({ homeWorldId: DEFAULT_HOME_WORLD_ID, includeVendors: true })
  })

  it('clears models and refreshes pricing when the home world changes in MANUAL', async () => {
    const model = manualModel()
    vi.mocked(fetchPlanModel).mockResolvedValue(model)
    usePlannerStore.setState({
      model,
      pricingModel: model,
      plans: [manualPlan],
      targets: [{ ...manualTarget }],
      craftStrategy: 'MANUAL',
      status: 'success',
      dirty: false,
    })

    usePlannerStore.getState().setHomeWorld(42)
    let state = usePlannerStore.getState()
    expect(state.homeWorldId).toBe(42)
    expect(state.model).toBeNull()
    expect(state.pricingModel).toBeNull()
    expect(state.dirty).toBe(true)
    expect(fetchPlanModel).toHaveBeenCalledTimes(1)
    expect(vi.mocked(fetchPlanModel).mock.calls[0][0].homeWorldId).toBe(42)

    await vi.waitFor(() => {
      expect(usePlannerStore.getState().pricingModel).toBe(model)
    })
    state = usePlannerStore.getState()
    expect(state.homeWorldId).toBe(42)
    expect(state.model).toBeNull()

    // Restore settings the other tests assume.
    usePlannerStore.setState({ homeWorldId: DEFAULT_HOME_WORLD_ID })
  })

  it('clears models and refreshes pricing when targets change in MANUAL', async () => {
    const model = manualModel()
    vi.mocked(fetchPlanModel).mockResolvedValue(model)
    usePlannerStore.setState({
      model,
      pricingModel: model,
      targets: [{ ...manualTarget }, { ...manualTarget, itemId: 101, name: 'Other' }],
      craftStrategy: 'MANUAL',
      manualChoices: { 200: 'BUY' },
    })

    usePlannerStore.getState().removeTarget(101)
    let state = usePlannerStore.getState()
    expect(state.model).toBeNull()
    expect(state.pricingModel).toBeNull()
    expect(state.manualChoices).toEqual({ 200: 'BUY' })
    expect(fetchPlanModel).toHaveBeenCalledTimes(1)
    await vi.waitFor(() => {
      expect(usePlannerStore.getState().pricingModel).toBe(model)
    })

    vi.mocked(fetchPlanModel).mockClear()
    usePlannerStore.getState().addTarget(item)
    state = usePlannerStore.getState()
    expect(state.model).toBeNull()
    expect(state.pricingModel).toBeNull()
    expect(state.manualChoices).toEqual({ 200: 'BUY' })
    expect(fetchPlanModel).toHaveBeenCalledTimes(1)
    await vi.waitFor(() => {
      expect(usePlannerStore.getState().pricingModel).toBe(model)
    })
  })

  it('cancels an in-flight model fetch and returns to idle without solving', async () => {
    let receivedSignal: AbortSignal | undefined
    vi.mocked(fetchPlanModel).mockImplementation(
      (_body, signal) =>
        new Promise<PlanModelResponse>((_resolve, reject) => {
          receivedSignal = signal
          signal?.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError')),
          )
        }),
    )

    usePlannerStore.setState({
      targets: [{ ...manualTarget }],
      plans: [],
      craftStrategy: 'AUTO',
      status: 'idle',
      dirty: false,
    })

    const pending = usePlannerStore.getState().calculate()
    expect(usePlannerStore.getState().status).toBe('loading')

    usePlannerStore.getState().cancelSolve()

    expect(receivedSignal?.aborted).toBe(true)
    await pending

    const state = usePlannerStore.getState()
    expect(state.status).toBe('idle')
    expect(state.isRefreshing).toBe(false)
    expect(state.error).toBeNull()
    expect(solveInWorker).not.toHaveBeenCalled()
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

  it('enters MANUAL without overwriting explicit locks or choices, and restores saved locks on leave', async () => {
    const model = manualModel()
    vi.mocked(fetchPlanModel).mockResolvedValue(model)

    usePlannerStore.setState({
      model,
      plans: [manualPlan],
      targets: [{ ...manualTarget, lock: 'BUY' }],
      manualChoices: { 300: 'BUY' },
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
    expect(usePlannerStore.getState().targets[0].lock).toBe('BUY')
    expect(usePlannerStore.getState().manualChoices).toEqual({ 300: 'BUY' })

    await vi.waitFor(() => {
      expect(usePlannerStore.getState().pricingModel).toBe(model)
    })

    // Locks changed while MANUAL still restore the pre-MANUAL snapshot.
    usePlannerStore.getState().setLock(manualTarget.itemId, 'AUTO')
    usePlannerStore.getState().setCraftStrategy('AUTO')

    expect(usePlannerStore.getState().targets[0].lock).toBe('BUY')
    expect(usePlannerStore.getState().pricingModel).toBeNull()
    expect(usePlannerStore.getState().manualChoices).toEqual({ 300: 'BUY' })
    expect(fetchPlanModel).toHaveBeenCalledTimes(1)
    expect(solveInWorker).not.toHaveBeenCalled()
  })

  it('does not seed an AUTO target lock or subcraft choices when entering MANUAL', async () => {
    const model = manualModel()
    vi.mocked(fetchPlanModel).mockResolvedValue(model)

    usePlannerStore.setState({
      model,
      plans: [manualPlan],
      targets: [{ ...manualTarget, lock: 'AUTO' }],
      manualChoices: {},
      craftStrategy: 'AUTO',
      status: 'success',
    })

    usePlannerStore.getState().setCraftStrategy('MANUAL')
    expect(usePlannerStore.getState().targets[0].lock).toBe('AUTO')
    expect(usePlannerStore.getState().manualChoices).toEqual({})
    expect(fetchPlanModel).toHaveBeenCalledTimes(1)
    await vi.waitFor(() => {
      expect(usePlannerStore.getState().pricingModel).toBe(model)
    })

    usePlannerStore.getState().setCraftStrategy('AUTO')
    expect(usePlannerStore.getState().targets[0].lock).toBe('AUTO')
    expect(usePlannerStore.getState().pricingModel).toBeNull()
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

    // A demand change keeps the existing model without refetching.
    usePlannerStore.getState().setQuantity(manualTarget.itemId, 4)
    expect(usePlannerStore.getState().pricingModel).toBe(model)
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

describe('planner store MANUAL choices across calculate and Pareto plans', () => {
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

  it('does not seed target locks or choices from the returned plan after calculate', async () => {
    const model = manualModel()
    vi.mocked(fetchPlanModel).mockResolvedValue(model)
    vi.mocked(solveInWorker).mockResolvedValue(solveResult([craftedSubPlan]))

    usePlannerStore.setState({
      targets: [{ ...manualTarget, lock: 'AUTO' }],
      plans: [],
      craftStrategy: 'MANUAL',
      status: 'idle',
      maxMoves: 14,
      manualChoices: { 300: 'BUY' },
    })

    await usePlannerStore.getState().calculate()

    const state = usePlannerStore.getState()
    expect(state.plans).toEqual([craftedSubPlan])
    expect(state.targets[0].lock).toBe('AUTO')
    expect(state.manualChoices).toEqual({ 300: 'BUY' })
    expect(solveInWorker).toHaveBeenCalledTimes(1)
    const solveBody = vi.mocked(fetchPlanModel).mock.calls[0][0]
    expect(solveBody.locks).toEqual({ 300: 'BUY' })

    // finally triggers the unlocked pricing refresh for MANUAL.
    await vi.waitFor(() => {
      expect(fetchPlanModel).toHaveBeenCalledTimes(2)
    })
    expect(vi.mocked(fetchPlanModel).mock.calls[1][0].locks).toEqual({})
  })

  it('uses the full pricing model for calculate locks rather than the locked model', async () => {
    const full = manualModel()
    const pruned: PlanModelResponse = {
      ...full,
      recipes: full.recipes.filter((recipe) => recipe.resultItemId === 100),
    }
    vi.mocked(fetchPlanModel).mockResolvedValue(pruned)
    vi.mocked(solveInWorker).mockResolvedValue(solveResult([craftedSubPlan]))

    usePlannerStore.setState({
      targets: [{ ...manualTarget, lock: 'CRAFT' }],
      plans: [],
      craftStrategy: 'MANUAL',
      status: 'idle',
      maxMoves: 15,
      model: pruned,
      pricingModel: full,
      manualChoices: { 200: 'CRAFT' },
    })

    await usePlannerStore.getState().calculate()

    const solveBody = vi.mocked(fetchPlanModel).mock.calls[0][0]
    expect(solveBody.locks).toEqual({ 100: 'CRAFT', 200: 'CRAFT' })
    expect(usePlannerStore.getState().manualChoices).toEqual({ 200: 'CRAFT' })
    expect(usePlannerStore.getState().targets[0].lock).toBe('CRAFT')
  })

  it('keeps explicit choices and locks when the selected Pareto plan changes', async () => {
    const model = manualModel()
    vi.mocked(fetchPlanModel).mockResolvedValue(model)
    vi.mocked(solveInWorker).mockResolvedValue(
      solveResult([craftedSubPlan, purchasedSubPlan]),
    )

    usePlannerStore.setState({
      targets: [{ ...manualTarget, lock: 'CRAFT' }],
      plans: [],
      craftStrategy: 'MANUAL',
      status: 'idle',
      maxMoves: 16,
      manualChoices: { 300: 'BUY' },
    })

    await usePlannerStore.getState().calculate()

    let state = usePlannerStore.getState()
    expect(state.plans).toEqual([craftedSubPlan, purchasedSubPlan])
    expect(state.targets[0].lock).toBe('CRAFT')
    expect(state.manualChoices).toEqual({ 300: 'BUY' })
    expect(state.dirty).toBe(false)
    expect(state.selectedPlan).toBe(0)

    usePlannerStore.getState().selectPlan(1)

    state = usePlannerStore.getState()
    expect(state.selectedPlan).toBe(1)
    expect(state.targets[0].lock).toBe('CRAFT')
    expect(state.manualChoices).toEqual({ 300: 'BUY' })
    expect(state.dirty).toBe(false)
  })

  it('stabilizes multi-recipe models for MANUAL before storing and solving', async () => {
    const model = manualModel()
    const extra = {
      id: 99,
      resultItemId: 100,
      yield: 2,
      canHq: true,
      ingredients: [{ itemId: 300, amount: 1 }],
    }
    const multi: PlanModelResponse = { ...model, recipes: [...model.recipes, extra] }
    vi.mocked(fetchPlanModel).mockResolvedValue(multi)
    vi.mocked(solveInWorker).mockResolvedValue(solveResult([craftedSubPlan]))

    usePlannerStore.setState({
      targets: [{ ...manualTarget, lock: 'CRAFT' }],
      plans: [],
      craftStrategy: 'MANUAL',
      status: 'idle',
      maxMoves: 27,
      manualChoices: {},
    })

    await usePlannerStore.getState().calculate()

    const solvedModel = vi.mocked(solveInWorker).mock.calls[0][0]
    expect(solvedModel.recipes.filter((recipe) => recipe.resultItemId === 100).map((r) => r.id)).toEqual([1])
    expect(usePlannerStore.getState().model?.recipes.map((recipe) => recipe.id)).toEqual([1, 2, 3])
  })

  it('keeps all recipes untouched outside MANUAL', async () => {
    const model = manualModel()
    const extra = {
      id: 99,
      resultItemId: 100,
      yield: 2,
      canHq: true,
      ingredients: [{ itemId: 300, amount: 1 }],
    }
    const multi: PlanModelResponse = { ...model, recipes: [...model.recipes, extra] }
    vi.mocked(fetchPlanModel).mockResolvedValue(multi)
    vi.mocked(solveInWorker).mockResolvedValue(solveResult([craftedSubPlan]))

    usePlannerStore.setState({
      targets: [{ ...manualTarget }],
      plans: [],
      craftStrategy: 'AUTO',
      status: 'idle',
      maxMoves: 28,
    })

    await usePlannerStore.getState().calculate()

    expect(vi.mocked(solveInWorker).mock.calls[0][0].recipes.map((recipe) => recipe.id)).toEqual([
      1, 2, 3, 99,
    ])
    expect(usePlannerStore.getState().model?.recipes).toHaveLength(4)
  })

  it('keeps explicit choices and locks across a quantity change and recalculation', async () => {
    const model = manualModel()
    vi.mocked(fetchPlanModel).mockResolvedValue(model)
    vi.mocked(solveInWorker).mockResolvedValue(solveResult([craftedSubPlan]))

    usePlannerStore.setState({
      targets: [{ ...manualTarget, lock: 'CRAFT' }],
      plans: [manualPlan],
      craftStrategy: 'MANUAL',
      status: 'success',
      maxMoves: 17,
      pricingModel: model,
      manualChoices: { 200: 'BUY' },
      dirty: false,
    })

    usePlannerStore.getState().setQuantity(manualTarget.itemId, 4)
    expect(usePlannerStore.getState().manualChoices).toEqual({ 200: 'BUY' })
    expect(usePlannerStore.getState().dirty).toBe(true)

    await usePlannerStore.getState().calculate()

    const state = usePlannerStore.getState()
    expect(state.targets[0]).toMatchObject({ quantity: 4, lock: 'CRAFT' })
    expect(state.manualChoices).toEqual({ 200: 'BUY' })
    const solveBody = vi.mocked(fetchPlanModel).mock.calls[0][0]
    expect(solveBody.locks).toEqual({ 100: 'CRAFT', 200: 'BUY' })
    expect(solveBody.targets[0].quantity).toBe(4)
  })
})