import { describe, expect, it } from 'vitest'

import type { PlanModelResponse } from '../api/types'
import {
  FALLBACK_MAX_LOTS_PER_SKU,
  FALLBACK_MAX_RUNS_PER_RECIPE,
  FALLBACK_MAX_VENDOR_QUANTITY,
  FALLBACK_ROUTE_COST,
  FALLBACK_TRAVEL,
  resolveLimits,
} from '../solver/limits'
import { buildMip } from '../solver/model'

function model(overrides: Partial<PlanModelResponse> = {}): PlanModelResponse {
  return {
    pricesAsOf: '2026-11-27T00:00:00Z',
    homeWorldId: 39,
    maxMoves: 4,
    worlds: [
      { id: 39, name: 'Omega', dataCenterId: 'chaos', physicalDc: 'europe', region: 'Europe' },
      { id: 66, name: 'Raiden', dataCenterId: 'light', physicalDc: 'europe', region: 'Europe' },
      { id: 67, name: 'Shiva', dataCenterId: 'light', physicalDc: 'europe', region: 'Europe' },
    ],
    items: [
      { itemId: 5371, name: 'Walnut Lumber', canBeHq: true },
      { itemId: 4, name: 'Wind Shard', canBeHq: false },
    ],
    demands: [{ itemId: 5371, name: 'Walnut Lumber', hq: false, quantity: 1 }],
    qualityOverrides: {},
    recipes: [
      {
        id: 1056,
        resultItemId: 5371,
        yield: 1,
        canHq: true,
        ingredients: [{ itemId: 4, amount: 2 }],
      },
    ],
    lots: [
      { itemId: 5371, worldId: 66, hq: false, pricePerUnit: 100, quantity: 5, total: 500 },
    ],
    vendors: [{ itemId: 4, price: 10, vendor: null }],
    warnings: [],
    ...overrides,
  }
}

function rowEntries(mip: ReturnType<typeof buildMip>, row: number): Map<number, number> {
  const start = mip.raw.matrix.start[row]
  const end = mip.raw.matrix.start[row + 1]
  const entries = new Map<number, number>()
  for (let index = start; index < end; index += 1) {
    entries.set(mip.raw.matrix.index[index], mip.raw.matrix.value[index])
  }
  return entries
}

describe('round-3 limits', () => {
  it('falls back to the server constants when /meta has no round-3 fields', () => {
    const limits = resolveLimits()

    expect(limits.maxLotsPerSku).toBe(FALLBACK_MAX_LOTS_PER_SKU)
    expect(limits.maxRunsPerRecipe).toBe(FALLBACK_MAX_RUNS_PER_RECIPE)
    expect(limits.maxVendorQuantity).toBe(FALLBACK_MAX_VENDOR_QUANTITY)
    expect(limits.routeCost).toEqual(FALLBACK_ROUTE_COST)
    expect(limits.travel).toEqual(FALLBACK_TRAVEL)
  })

  it('builds a server-equivalent travel matrix when /meta has no travel', () => {
    const { travel } = resolveLimits()

    expect(travel.physicalDataCenters.map((physical) => physical.id)).toEqual([
      'north-america',
      'europe',
      'oceania',
      'japan',
    ])
    expect(travel.costs.world).toBe(1)
    expect(travel.costs.base.europe).toEqual({
      'north-america': 7,
      europe: 1,
      oceania: 7,
      japan: null,
    })
    expect(travel.reachability.europe).toEqual({
      'north-america': 'temporary',
      europe: 'same',
      oceania: 'open',
      japan: 'blocked',
    })
    expect(travel.reachability.oceania).toEqual({
      'north-america': 'blocked',
      europe: 'blocked',
      oceania: 'same',
      japan: 'blocked',
    })
    expect(travel.reachability.japan).toMatchObject({
      'north-america': 'blocked',
      europe: 'blocked',
      oceania: 'open',
      japan: 'same',
    })
  })

  it('uses /meta travel when present', () => {
    const travel = { ...FALLBACK_TRAVEL, revision: '2026-12-01' }
    const limits = resolveLimits(undefined, undefined, travel)

    expect(limits.travel).toBe(travel)
  })

  it('uses /meta values and ignores broken ones', () => {
    const limits = resolveLimits(
      {
        maxTargets: 10,
        maxRecipeItems: 100,
        maxMoves: 30,
        maxLotsPerSku: 12,
        maxRunsPerRecipe: 500,
        maxVendorQuantity: 50,
      },
      {
        euWorld: 2,
        materiaWorld: 3,
        euBase: 4,
        materiaBase: 5,
        bothDiscount: 6,
      },
    )

    expect(limits).toMatchObject({
      maxLotsPerSku: 12,
      maxRunsPerRecipe: 500,
      maxVendorQuantity: 50,
      routeCost: { euWorld: 2, materiaWorld: 3, euBase: 4, materiaBase: 5, bothDiscount: 6 },
    })

    const fallback = resolveLimits(
      { maxTargets: 1, maxRecipeItems: 1, maxMoves: 1, maxRunsPerRecipe: -1 },
      { euWorld: Number.NaN },
    )
    expect(fallback.maxRunsPerRecipe).toBe(FALLBACK_MAX_RUNS_PER_RECIPE)
    expect(fallback.routeCost.euWorld).toBe(FALLBACK_ROUTE_COST.euWorld)
  })

  it('applies recipe/vendor bounds and the travel route coefficients to the MIP', () => {
    const limits = resolveLimits(
      {
        maxTargets: 10,
        maxRecipeItems: 100,
        maxMoves: 30,
        maxRunsPerRecipe: 7,
        maxVendorQuantity: 11,
      },
      { euWorld: 2, materiaWorld: 3, euBase: 4, materiaBase: 5, bothDiscount: 6 },
    )
    const mip = buildMip(model(), 4, limits)

    expect(mip.travel).toBe(limits.travel)
    expect(mip.homePhysical).toBe('europe')
    expect(mip.raw.colUpper[mip.recipes[0].column]).toBe(7)
    expect(mip.raw.colUpper[mip.vendors[0].column]).toBe(11)

    const route = rowEntries(mip, mip.routeRow)
    const world = mip.worlds.find((entry) => entry.physical === 'europe')
    expect(world).toBeDefined()
    expect(route.get(world?.column ?? -1)).toBe(limits.travel.costs.world)
    const europe = mip.physicals.find((entry) => entry.physical === 'europe')
    expect(europe).toBeDefined()
    expect(route.get(europe?.column ?? -1)).toBe(
      limits.travel.costs.base.europe.europe,
    )
  })

  it('caps lots per SKU defensively', () => {
    const mip = buildMip(
      model({
        lots: [
          { itemId: 5371, worldId: 66, hq: false, pricePerUnit: 100, quantity: 5, total: 500 },
          { itemId: 5371, worldId: 67, hq: false, pricePerUnit: 90, quantity: 5, total: 450 },
          { itemId: 5371, worldId: 66, hq: false, pricePerUnit: 95, quantity: 5, total: 475 },
        ],
      }),
      4,
      resolveLimits({
        maxTargets: 10,
        maxRecipeItems: 100,
        maxMoves: 30,
        maxLotsPerSku: 2,
      }),
    )

    expect(mip.lots).toHaveLength(2)
    // One cheapest lot per world first.
    expect(mip.lots.map((ref) => ref.lot.pricePerUnit).sort((a, b) => a - b)).toEqual([
      90, 95,
    ])
  })
})
