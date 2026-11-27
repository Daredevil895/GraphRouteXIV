import { beforeEach, describe, expect, it } from 'vitest'

import type { ItemSummary, MetaResponse, PlanOption } from '../api/types'
import { FALLBACK_MAX_TARGETS, usePlannerStore } from '../store/planner'

const item: ItemSummary = {
  id: 5371,
  name: 'Walnut Lumber',
  iconId: 22456,
  iconUrl: 'https://example.test/icon.png',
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

beforeEach(() => {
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
    resultQualityOverrides: {},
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
