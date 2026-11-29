import { describe, expect, it } from 'vitest'

import type { PlanModelResponse } from '../api/types'
import { buildMip } from '../solver/model'
import { buildPlan, isUsableSolution } from '../solver/solve'

function model(): PlanModelResponse {
  return {
    pricesAsOf: '2026-11-27T00:00:00Z',
    homeWorldId: 39,
    maxMoves: 4,
    worlds: [
      { id: 39, name: 'Omega', dataCenterId: 'chaos', physicalDc: 'europe', region: 'Europe' },
      { id: 66, name: 'Raiden', dataCenterId: 'light', physicalDc: 'europe', region: 'Europe' },
    ],
    items: [{ itemId: 5371, name: 'Walnut Lumber', canBeHq: true }],
    demands: [{ itemId: 5371, name: 'Walnut Lumber', hq: false, quantity: 1 }],
    qualityOverrides: {},
    recipes: [],
    lots: [
      { itemId: 5371, worldId: 66, hq: false, pricePerUnit: 100, quantity: 1, total: 100 },
    ],
    vendors: [],
    warnings: [],
  }
}

describe('isUsableSolution', () => {
  it('rejects an empty solution vector', () => {
    expect(isUsableSolution(new Float64Array(0), 100)).toBe(false)
  })

  it('rejects an all-zero solution (the timelimit/no-incumbent point)', () => {
    expect(isUsableSolution(new Float64Array(8), 100)).toBe(false)
  })

  it('rejects a solution with no column above the 0.5 threshold', () => {
    const values = new Float64Array([0.5, 0.25, 0.4])
    expect(isUsableSolution(values, 100)).toBe(false)
  })

  it('rejects values containing only NaN', () => {
    const values = new Float64Array([Number.NaN, Number.NaN])
    expect(isUsableSolution(values, 100)).toBe(false)
  })

  it.each([
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    0,
    -1,
  ])('rejects non-finite or non-positive cost %s', (cost) => {
    const values = new Float64Array([1, 0, 0])
    expect(isUsableSolution(values, cost)).toBe(false)
  })

  it('accepts a nonzero solution with a finite positive cost', () => {
    const values = new Float64Array([0, 1, 0])
    expect(isUsableSolution(values, 105)).toBe(true)
  })

  it('rejects the exact bug signature: all-zero point with cost 0', () => {
    // `objective = Infinity` falls back to `objectiveFromValues`, which is 0
    // for an all-zero vector.
    expect(isUsableSolution(new Float64Array(16), 0)).toBe(false)
  })
})

describe('solver acceptance', () => {
  it('accepts the vector of a real plan and rejects the empty one', () => {
    const mip = buildMip(model(), 4)
    const lot = mip.lots[0]

    const empty = new Float64Array(mip.raw.numCol)
    const emptyPlan = buildPlan(mip, empty, 0, false)
    expect(emptyPlan.purchases).toHaveLength(0)
    expect(isUsableSolution(empty, emptyPlan.totalCost)).toBe(false)

    const values = new Float64Array(mip.raw.numCol)
    values[lot.column] = 1
    const totalCost = Math.round(mip.raw.colCost[lot.column])
    const plan = buildPlan(mip, values, totalCost, true)

    expect(plan.purchases).toHaveLength(1)
    expect(plan.totalCost).toBe(105)
    expect(isUsableSolution(values, plan.totalCost)).toBe(true)
  })
})
