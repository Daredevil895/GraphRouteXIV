import { describe, expect, it } from 'vitest'

import type { PlanModelResponse } from '../api/types'
import { buildMip, skuKey } from '../solver/model'
import { buildPlan } from '../solver/solve'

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

describe('market tax', () => {
  function singleLotModel(overrides: Partial<PlanModelResponse> = {}): PlanModelResponse {
    return model({
      demands: [{ itemId: 5371, name: 'Walnut Lumber', hq: false, quantity: 1 }],
      lots: [
        { itemId: 5371, worldId: 66, hq: false, pricePerUnit: 100, quantity: 1, total: 100 },
      ],
      ...overrides,
    })
  }

  it('adds the default 5% tax to a market lot column and purchase', () => {
    const mip = buildMip(singleLotModel(), 4)
    const lot = mip.lots[0]

    expect(mip.marketTaxPercent).toBe(5)
    expect(mip.raw.colCost[lot.column]).toBe(105)

    const values = new Float64Array(mip.raw.numCol)
    values[lot.column] = 1
    const plan = buildPlan(mip, values, mip.raw.colCost[lot.column], true)

    expect(plan.purchases).toHaveLength(1)
    expect(plan.purchases[0]).toMatchObject({
      lineTotal: 100,
      tax: 5,
      totalWithTax: 105,
      vendor: null,
    })
    expect(plan.totalCost).toBe(105)
    expect(plan.purchases.reduce((sum, purchase) => sum + purchase.totalWithTax, 0)).toBe(
      plan.totalCost,
    )
  })

  it('uses the model percent for market lots and never taxes NPC vendors', () => {
    const taxed = buildMip(singleLotModel({ marketTaxPercent: 3 }), 4)
    expect(taxed.marketTaxPercent).toBe(3)
    expect(taxed.raw.colCost[taxed.lots[0].column]).toBe(103)

    const vendorMip = buildMip(
      model({
        demands: [{ itemId: 4, name: 'Wind Shard', hq: false, quantity: 2 }],
        lots: [],
        vendors: [{ itemId: 4, price: 10, vendor: null }],
        marketTaxPercent: 5,
      }),
      4,
    )
    const vendor = vendorMip.vendors[0]
    const values = new Float64Array(vendorMip.raw.numCol)
    values[vendor.column] = 2
    const plan = buildPlan(vendorMip, values, vendorMip.raw.colCost[vendor.column] * 2, true)

    expect(plan.purchases).toHaveLength(1)
    expect(plan.purchases[0]).toMatchObject({
      lineTotal: 20,
      tax: 0,
      totalWithTax: 20,
      vendor: null,
    })
    expect(plan.totalCost).toBe(20)
  })

  it('keeps a mixed market + vendor plan exactly consistent', () => {
    const mip = buildMip(
      model({
        worlds: [
          {
            id: 39,
            name: 'Omega',
            dataCenterId: 'chaos',
            physicalDc: 'europe',
            region: 'Europe',
          },
          {
            id: 66,
            name: 'Raiden',
            dataCenterId: 'light',
            physicalDc: 'europe',
            region: 'Europe',
          },
          {
            id: 67,
            name: 'Twintania',
            dataCenterId: 'light',
            physicalDc: 'europe',
            region: 'Europe',
          },
        ],
        demands: [{ itemId: 5371, name: 'Walnut Lumber', hq: false, quantity: 2 }],
        lots: [
          { itemId: 5371, worldId: 66, hq: false, pricePerUnit: 100, quantity: 1, total: 100 },
          { itemId: 5371, worldId: 67, hq: false, pricePerUnit: 200, quantity: 1, total: 200 },
        ],
        vendors: [{ itemId: 4, price: 10, vendor: null }],
      }),
      4,
    )

    const lot66 = mip.lots.find((ref) => ref.lot.worldId === 66)
    const lot67 = mip.lots.find((ref) => ref.lot.worldId === 67)
    const vendor = mip.vendors.find((ref) => ref.itemId === 4)
    if (!lot66 || !lot67 || !vendor) {
      throw new Error('expected two market lots and one vendor column')
    }

    const values = new Float64Array(mip.raw.numCol)
    values[lot66.column] = 1
    values[lot67.column] = 1
    values[vendor.column] = 3

    let objective = 0
    for (let column = 0; column < mip.raw.numCol; column += 1) {
      objective += mip.raw.colCost[column] * values[column]
    }
    const plan = buildPlan(mip, values, Math.round(objective), true)

    const marketPurchases = plan.purchases.filter((purchase) => purchase.worldId !== 0)
    expect(marketPurchases).toHaveLength(2)
    expect(new Set(marketPurchases.map((purchase) => purchase.worldId)).size).toBe(2)
    for (const purchase of marketPurchases) {
      expect(purchase.totalWithTax).toBe(
        purchase.lineTotal + Math.floor((purchase.lineTotal * 5) / 100),
      )
    }

    const vendorPurchase = plan.purchases.find((purchase) => purchase.worldId === 0)
    expect(vendorPurchase).toBeDefined()
    expect(vendorPurchase?.tax).toBe(0)
    expect(vendorPurchase?.totalWithTax).toBe(vendorPurchase?.lineTotal)

    const sumWithTax = plan.purchases.reduce(
      (sum, purchase) => sum + purchase.totalWithTax,
      0,
    )
    expect(sumWithTax).toBe(105 + 210 + 30)
    expect(plan.totalCost).toBe(sumWithTax)
  })
})

describe('ADR 0008 route model', () => {
  const home = {
    id: 39,
    name: 'Omega',
    dataCenterId: 'chaos',
    physicalDc: 'europe',
    region: 'Europe',
  }
  const euWorld = {
    id: 66,
    name: 'Raiden',
    dataCenterId: 'light',
    physicalDc: 'europe',
    region: 'Europe',
  }
  const naWorld = {
    id: 1,
    name: 'Adamantoise',
    dataCenterId: 'aether',
    physicalDc: 'north-america',
    region: 'NA',
  }

  function routeEntry(
    mip: ReturnType<typeof buildMip>,
    kind: 'world' | 'physical',
    id: number | string,
  ): number | undefined {
    const column =
      kind === 'world'
        ? mip.worlds.find((world) => world.worldId === id)?.column
        : mip.physicals.find((physical) => physical.physical === id)?.column
    if (column === undefined) {
      return undefined
    }
    return rowEntries(mip, mip.routeRow).get(column)
  }

  it('charges one world move plus the physical base for each visited DC', () => {
    const mip = buildMip(
      model({
        worlds: [home, euWorld, naWorld],
        demands: [{ itemId: 5371, name: 'Walnut Lumber', hq: false, quantity: 2 }],
        lots: [
          { itemId: 5371, worldId: 66, hq: false, pricePerUnit: 100, quantity: 1, total: 100 },
          { itemId: 5371, worldId: 1, hq: false, pricePerUnit: 100, quantity: 1, total: 100 },
        ],
      }),
      20,
    )

    expect(mip.homePhysical).toBe('europe')
    expect(routeEntry(mip, 'world', 66)).toBe(1)
    expect(routeEntry(mip, 'world', 1)).toBe(1)
    expect(routeEntry(mip, 'physical', 'europe')).toBe(1)
    expect(routeEntry(mip, 'physical', 'north-america')).toBe(7)

    const values = new Float64Array(mip.raw.numCol)
    const euLot = mip.lots.find((ref) => ref.lot.worldId === 66)
    const naLot = mip.lots.find((ref) => ref.lot.worldId === 1)
    if (!euLot || !naLot) {
      throw new Error('expected both market lots')
    }
    values[euLot.column] = 1
    values[naLot.column] = 1
    const plan = buildPlan(mip, values, 1000, true)

    // 7 (NA base) + 1 (EU base) + 2 world moves.
    expect(plan.moves).toBe(10)
  })

  it('throws when a bought world is in a physical DC blocked from home', () => {
    const blocked = model({
      worlds: [
        home,
        {
          id: 90,
          name: 'Tonberry',
          dataCenterId: 'elemental',
          physicalDc: 'japan',
          region: 'JP',
        },
      ],
      lots: [
        { itemId: 5371, worldId: 90, hq: false, pricePerUnit: 100, quantity: 1, total: 100 },
      ],
    })

    expect(() => buildMip(blocked, 4)).toThrow(/No travel base cost/)
  })
})
