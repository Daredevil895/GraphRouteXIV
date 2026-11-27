import { beforeEach, describe, expect, it } from 'vitest'

import type { ItemSummary, PlanOption } from '../api/types'
import { MAX_TARGETS, usePlannerStore } from '../store/planner'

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

beforeEach(() => {
  usePlannerStore.setState({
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

  it('stops at MAX_TARGETS', () => {
    for (let index = 0; index < MAX_TARGETS + 3; index += 1) {
      usePlannerStore.getState().addTarget({ ...item, id: item.id + index, name: `Item ${index}` })
    }

    expect(usePlannerStore.getState().targets).toHaveLength(MAX_TARGETS)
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
