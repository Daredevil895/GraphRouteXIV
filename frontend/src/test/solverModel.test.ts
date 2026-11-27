import { describe, expect, it } from 'vitest'

import type { PlanModelResponse } from '../api/types'
import { buildMip, skuKey } from '../solver/model'

function model(overrides: Partial<PlanModelResponse> = {}): PlanModelResponse {
  return {
    pricesAsOf: '2026-11-27T00:00:00Z',
    homeWorldId: 39,
    maxMoves: 4,
    worlds: [
      { id: 39, name: 'Omega', dataCenterId: 'chaos', physicalDc: 'europe', region: 'Europe' },
      { id: 66, name: 'Raiden', dataCenterId: 'light', physicalDc: 'europe', region: 'Europe' },
    ],
    items: [
      { itemId: 5371, name: 'Walnut Lumber', canBeHq: true },
      { itemId: 4, name: 'Wind Shard', canBeHq: false },
    ],
    demands: [{ itemId: 5371, name: 'Walnut Lumber', hq: true, quantity: 3 }],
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
      { itemId: 5371, worldId: 66, hq: true, pricePerUnit: 100, quantity: 5, total: 500 },
      { itemId: 5371, worldId: 66, hq: false, pricePerUnit: 80, quantity: 5, total: 400 },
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

function rowFor(mip: ReturnType<typeof buildMip>, itemId: number, hq: boolean): number {
  return mip.skus.findIndex((sku) => sku.itemId === itemId && sku.hq === hq)
}

describe('buildMip SKU model', () => {
  it('keeps NQ and HQ demand in separate balance rows', () => {
    const mip = buildMip(model(), 4)
    const hqRow = rowFor(mip, 5371, true)
    const nqRow = rowFor(mip, 5371, false)

    expect(mip.demand.get(skuKey(5371, true))).toBe(3)
    expect(mip.demand.get(skuKey(5371, false))).toBeUndefined()
    expect(mip.raw.rowLower[hqRow]).toBe(3)
    expect(mip.raw.rowLower[nqRow]).toBe(0)
  })

  it('supplies HQ from HQ lots only and NQ from NQ lots only', () => {
    const mip = buildMip(model(), 4)
    const hqRow = rowEntries(mip, rowFor(mip, 5371, true))
    const nqRow = rowEntries(mip, rowFor(mip, 5371, false))

    const hqLot = mip.lots.find((ref) => ref.lot.hq)
    const nqLot = mip.lots.find((ref) => !ref.lot.hq)
    expect(hqLot).toBeDefined()
    expect(nqLot).toBeDefined()

    expect(hqRow.get(hqLot?.column ?? -1)).toBe(5)
    expect(hqRow.get(nqLot?.column ?? -1)).toBeUndefined()
    expect(nqRow.get(nqLot?.column ?? -1)).toBe(5)
    expect(nqRow.get(hqLot?.column ?? -1)).toBeUndefined()
  })

  it('consumes NQ ingredients from both NQ and HQ recipe runs', () => {
    const mip = buildMip(model(), 4)
    const ingredientRow = rowEntries(mip, rowFor(mip, 4, false))
    const nqRun = mip.recipes.find((ref) => !ref.hq)
    const hqRun = mip.recipes.find((ref) => ref.hq)

    expect(nqRun).toBeDefined()
    expect(hqRun).toBeDefined()
    expect(ingredientRow.get(nqRun?.column ?? -1)).toBe(-2)
    expect(ingredientRow.get(hqRun?.column ?? -1)).toBe(-2)
  })

  it('applies material quality overrides to the configured SKU', () => {
    const mip = buildMip(model({ qualityOverrides: { 4: 'HQ' } }), 4)
    const nqIngredientRow = rowEntries(mip, rowFor(mip, 4, false))
    const hqIngredientRow = rowEntries(mip, rowFor(mip, 4, true))
    const nqRun = mip.recipes.find((ref) => !ref.hq)
    const hqRun = mip.recipes.find((ref) => ref.hq)

    expect(nqRun).toBeDefined()
    expect(hqRun).toBeDefined()
    expect(nqIngredientRow.get(nqRun?.column ?? -1)).toBeUndefined()
    expect(nqIngredientRow.get(hqRun?.column ?? -1)).toBeUndefined()
    expect(hqIngredientRow.get(nqRun?.column ?? -1)).toBe(-2)
    expect(hqIngredientRow.get(hqRun?.column ?? -1)).toBe(-2)
  })

  it('collapses vendor zones to the cheapest offer per item when vendorPrices is absent', () => {
    const mip = buildMip(
      model({
        vendors: [
          { itemId: 4, price: 10, vendor: null },
          { itemId: 4, price: 5, vendor: null },
        ],
      }),
      4,
    )

    expect(mip.vendors).toHaveLength(1)
    expect(mip.vendors[0].price).toBe(5)
  })

  it('uses the round-3 vendorPrices map when the server sends it', () => {
    const mip = buildMip(
      model({
        vendorPrices: { '4': 3 },
        vendors: [
          { itemId: 4, price: 10, vendor: null },
          { itemId: 4, price: 5, vendor: null },
        ],
      }),
      4,
    )

    expect(mip.vendors).toHaveLength(1)
    expect(mip.vendors[0]).toMatchObject({ itemId: 4, price: 3 })
  })

  it('falls back to collapsed vendors for items missing from vendorPrices', () => {
    const mip = buildMip(
      model({
        vendorPrices: { '999': 1 },
        vendors: [{ itemId: 4, price: 7, vendor: null }],
      }),
      4,
    )

    expect(mip.vendors).toHaveLength(1)
    expect(mip.vendors[0]).toMatchObject({ itemId: 4, price: 7 })
  })

  it('supplies vendor only for the NQ SKU', () => {
    const mip = buildMip(model(), 4)
    const nqRow = rowEntries(mip, rowFor(mip, 4, false))
    const hqRow = rowEntries(mip, rowFor(mip, 4, true))
    const vendor = mip.vendors[0]

    expect(nqRow.get(vendor.column)).toBe(1)
    expect(hqRow.get(vendor.column)).toBeUndefined()
  })

  it('creates no HQ recipe variables when canHq is false', () => {
    const mip = buildMip(
      model({
        recipes: [
          {
            id: 1056,
            resultItemId: 5371,
            yield: 1,
            canHq: false,
            ingredients: [{ itemId: 4, amount: 2 }],
          },
        ],
      }),
      4,
    )

    expect(mip.recipes).toHaveLength(1)
    expect(mip.recipes[0].hq).toBe(false)
    expect(mip.recipes.some((ref) => ref.hq)).toBe(false)
  })

  it('treats a missing canHq flag as HQ-capable (old servers)', () => {
    const mip = buildMip(
      model({
        recipes: [
          {
            id: 1056,
            resultItemId: 5371,
            yield: 1,
            ingredients: [{ itemId: 4, amount: 2 }],
          },
        ],
      }),
      4,
    )

    expect(mip.recipes).toHaveLength(2)
    expect(mip.recipes.filter((ref) => ref.hq)).toHaveLength(1)
  })
})
