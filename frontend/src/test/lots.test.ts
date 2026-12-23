import { describe, expect, it } from 'vitest'

import type { PlanModelLot, PlanModelResponse } from '../api/types'
import { combineCraftVariant, priceBuy, priceCraft } from '../lib/lots'
import type { SkuBuyPrice, SkuCraftPrice } from '../lib/lots'

function model(overrides: Partial<PlanModelResponse> = {}): PlanModelResponse {
  return {
    pricesAsOf: '2026-11-30T00:00:00.000Z',
    homeWorldId: 1,
    maxMoves: 0,
    marketTaxPercent: 0,
    worlds: [
      { id: 1, name: 'Chaos One', dataCenterId: 'Chaos', physicalDc: 'Europe', region: 'EU' },
      { id: 2, name: 'Light One', dataCenterId: 'Light', physicalDc: 'Europe', region: 'EU' },
      { id: 3, name: 'Materia One', dataCenterId: 'Materia', physicalDc: 'Oceania', region: 'OCE' },
      { id: 4, name: 'NA One', dataCenterId: 'Aether', physicalDc: 'north-america', region: 'NA' },
    ],
    items: [],
    demands: [],
    recipes: [],
    lots: [],
    vendors: [],
    vendorPrices: {},
    warnings: [],
    ...overrides,
  }
}

function lot(
  itemId: number,
  worldId: number,
  pricePerUnit: number,
  quantity: number,
  hq = false,
): PlanModelLot {
  return { itemId, worldId, hq, pricePerUnit, quantity, total: pricePerUnit * quantity }
}

const noVendors = { includeVendors: false }

describe('priceBuy lot eligibility', () => {
  it('ignores cheaper Materia lots and lots whose world metadata is missing', () => {
    const result = priceBuy(
      model({
        lots: [
          lot(10, 3, 1, 10), // Materia/Oceania: 10 units for 10 gil, ignored
          lot(10, 99, 2, 10), // world not in model.worlds, ignored
          lot(10, 1, 100, 5),
          lot(10, 2, 120, 2),
        ],
      }),
      10,
      false,
      7,
      noVendors,
    )

    expect(result.optimal?.total).toBe(740)
    expect(result.unit?.total).toBe(740)
    expect(result.optimal?.lots.map((entry) => entry.worldId).sort()).toEqual([1, 2])
  })

  it('filters eligibly by an explicit reachable physical set', () => {
    const m = model({
      lots: [lot(10, 1, 100, 5), lot(10, 3, 1, 10), lot(10, 4, 50, 5)],
    })

    const europeOnly = priceBuy(m, 10, false, 5, {
      includeVendors: false,
      allowedPhysicalDcs: new Set(['europe']),
    })
    expect(europeOnly.optimal?.lots.map((entry) => entry.worldId)).toEqual([1])
    expect(europeOnly.optimal?.total).toBe(500)

    const withNa = priceBuy(m, 10, false, 10, {
      includeVendors: false,
      allowedPhysicalDcs: new Set(['europe', 'north-america']),
    })
    expect(withNa.optimal?.lots.map((entry) => entry.worldId).sort()).toEqual([1, 4])
    expect(withNa.optimal?.lots.some((entry) => entry.worldId === 3)).toBe(false)
    expect(withNa.optimal?.total).toBe(750)
  })

  it('keeps the old EU-only fallback when no physical set is given', () => {
    const m = model({ lots: [lot(10, 1, 100, 5), lot(10, 3, 1, 10), lot(10, 4, 1, 10)] })

    const result = priceBuy(m, 10, false, 5, noVendors)

    expect(result.optimal?.lots.map((entry) => entry.worldId)).toEqual([1])
  })

  it('filters market lots by allowed world ids while keeping vendor fallback', () => {
    const m = model({
      lots: [lot(10, 1, 100, 5), lot(10, 2, 120, 2)],
      vendorPrices: { 10: 30 },
    })

    const routeOnly = priceBuy(m, 10, false, 2, {
      includeVendors: false,
      allowedWorldIds: new Set([2]),
    })
    expect(routeOnly.optimal?.lots.map((entry) => entry.worldId)).toEqual([2])
    expect(routeOnly.optimal?.total).toBe(240)

    const vendorsOnly = priceBuy(m, 10, false, 4, {
      includeVendors: true,
      allowedWorldIds: new Set(),
    })
    expect(vendorsOnly.optimal?.lots.map((entry) => entry.world)).toEqual(['NPC'])
    expect(vendorsOnly.optimal?.total).toBe(120)
  })
})

describe('priceBuy unit versus optimal', () => {
  it('matches the spec example: unit 800 with 5+1, optimal 740 with 5+2', () => {
    const result = priceBuy(
      model({
        lots: [lot(10, 1, 100, 5), lot(10, 2, 120, 2), lot(10, 1, 300, 1)],
      }),
      10,
      false,
      6,
      noVendors,
    )

    expect(result.needed).toBe(6)
    expect(result.unit?.total).toBe(800)
    expect(result.unit?.units).toBe(6)
    expect(result.unit?.lots.map((entry) => entry.quantity)).toEqual([5, 1])
    expect(result.unit?.average).toBeCloseTo(800 / 6)

    expect(result.optimal?.total).toBe(740)
    expect(result.optimal?.units).toBe(7)
    expect(result.optimal?.lots.map((entry) => entry.quantity)).toEqual([5, 2])
    expect(result.optimal?.average).toBeCloseTo(740 / 7)
  })

  it('buys a whole 10-unit lot for a need of 1 when no lot fits', () => {
    const result = priceBuy(model({ lots: [lot(10, 1, 50, 10)] }), 10, false, 1, noVendors)

    expect(result.unit?.total).toBe(500)
    expect(result.unit?.units).toBe(10)
    expect(result.unit?.lots).toHaveLength(1)
    expect(result.unit?.lots[0].quantity).toBe(10)
    expect(result.optimal?.total).toBe(500)
    expect(result.optimal?.units).toBe(10)
  })

  it('handles quantity-1 lots and ceils fractional needs', () => {
    const m = model({ lots: [lot(10, 1, 100, 1), lot(10, 2, 120, 1), lot(10, 1, 90, 1)] })
    const result = priceBuy(m, 10, false, 3, noVendors)

    expect(result.unit?.total).toBe(310)
    expect(result.unit?.units).toBe(3)
    expect(result.unit?.lots).toHaveLength(3)
    expect(result.optimal?.total).toBe(310)
    expect(priceBuy(m, 10, false, 2.2, noVendors).needed).toBe(3)
  })

  it('takes the smallest whole line when no lot fits, not the cheapest unit price', () => {
    // 5 Wind Shards: 99 @ 54 (5,613 taxed) beats 9,999 @ 45 (472,452 taxed).
    const result = priceBuy(
      model({
        marketTaxPercent: 5,
        lots: [lot(4, 1, 54, 99), lot(4, 1, 45, 9999)],
      }),
      4,
      false,
      5,
      noVendors,
    )

    expect(result.unit?.total).toBe(5613)
    expect(result.unit?.lots.map((entry) => entry.quantity)).toEqual([99])
  })

  it('uses the vendor for the remainder when a whole line costs more than the vendor', () => {
    const result = priceBuy(
      model({
        marketTaxPercent: 5,
        lots: [lot(4, 1, 45, 9999)],
        vendorPrices: { 4: 100 },
      }),
      4,
      false,
      5,
      { includeVendors: true },
    )

    expect(result.unit?.total).toBe(500)
    expect(result.unit?.lots.map((entry) => [entry.vendor, entry.quantity])).toEqual([[true, 5]])
  })
})

describe('priceBuy tax', () => {
  it('taxes each whole line and divides total by units for the average', () => {
    const result = priceBuy(
      model({ marketTaxPercent: 5, lots: [lot(10, 1, 100, 3)] }),
      10,
      false,
      3,
      noVendors,
    )

    const variant = result.optimal!
    expect(variant.lots[0].lineTotal).toBe(300)
    expect(variant.lots[0].tax).toBe(15)
    expect(variant.lots[0].total).toBe(315)
    expect(variant.lots[0].unitPrice).toBe(100)
    expect(variant.total).toBe(315)
    expect(variant.units).toBe(3)
    expect(variant.average).toBeCloseTo(105)
    expect(result.unit?.total).toBe(315)
  })
})

describe('priceBuy vendors', () => {
  it('uses the untaxed NPC vendor for NQ but never for HQ', () => {
    const m = model({ lots: [lot(20, 1, 100, 5)], vendorPrices: { 20: 30 } })

    const nq = priceBuy(m, 20, false, 4, { includeVendors: true })
    expect(nq.unit?.total).toBe(120)
    expect(nq.unit?.units).toBe(4)
    expect(nq.unit?.lots[0]).toMatchObject({
      itemId: 20,
      worldId: 0,
      world: 'NPC',
      quantity: 4,
      unitPrice: 30,
      lineTotal: 120,
      tax: 0,
      total: 120,
      vendor: true,
    })
    expect(nq.optimal?.total).toBe(120)

    const withoutVendors = priceBuy(m, 20, false, 4, noVendors)
    expect(withoutVendors.optimal?.total).toBe(500)

    const hqModel = model({ lots: [lot(20, 1, 100, 4, true)], vendorPrices: { 20: 30 } })
    const hq = priceBuy(hqModel, 20, true, 4, { includeVendors: true })
    expect(hq.optimal?.total).toBe(400)
    expect(hq.optimal?.lots.some((entry) => entry.vendor)).toBe(false)
  })

  it('prefers a cheaper vendor over a fitting lot and covers the remainder last', () => {
    const cheaper = priceBuy(
      model({ lots: [lot(20, 1, 100, 2)], vendorPrices: { 20: 60 } }),
      20,
      false,
      2,
      { includeVendors: true },
    )
    expect(cheaper.unit?.total).toBe(120)
    expect(cheaper.unit?.lots.map((entry) => entry.vendor)).toEqual([true])

    const remainder = priceBuy(
      model({ lots: [lot(20, 1, 100, 2)], vendorPrices: { 20: 400 } }),
      20,
      false,
      5,
      { includeVendors: true },
    )
    expect(remainder.unit?.total).toBe(1400)
    expect(remainder.unit?.units).toBe(5)
    expect(remainder.unit?.lots.map((entry) => [entry.vendor, entry.quantity])).toEqual([
      [false, 2],
      [true, 3],
    ])
    expect(remainder.optimal?.total).toBe(1400)
  })
})

describe('priceBuy supply', () => {
  it('returns both variants null when nothing can cover the need', () => {
    const result = priceBuy(
      model({ lots: [lot(10, 3, 1, 10)] }), // only a Materia lot
      10,
      false,
      3,
      { includeVendors: true },
    )

    expect(result.needed).toBe(3)
    expect(result.optimal).toBeNull()
    expect(result.unit).toBeNull()
  })
})

describe('priceCraft', () => {
  const recipeModel = model({
    recipes: [
      {
        id: 1,
        resultItemId: 100,
        yield: 2,
        canHq: true,
        ingredients: [
          { itemId: 200, amount: 3 },
          { itemId: 300, amount: 1 },
        ],
      },
    ],
    lots: [lot(200, 1, 10, 10), lot(300, 1, 20, 3)],
  })

  it('buys one level of ingredients for the recipe runs and prices the cost basis separately', () => {
    // needed 5 -> 3 runs; ingredients 200 x9 and 300 x3.
    const result = priceCraft(recipeModel, 100, false, 5, {
      includeVendors: false,
      qualityOverrides: {},
    })

    expect(result.needed).toBe(5)
    expect(result.optimal).not.toBeNull()
    expect(result.optimal?.total).toBe(160)
    expect(result.optimal?.costBasis).toBe(150)
    expect(result.optimal?.lots).toHaveLength(2)
    expect(result.optimal?.lots.map((entry) => entry.itemId)).toEqual([200, 300])
    expect(result.optimal?.lots.map((entry) => entry.quantity)).toEqual([10, 3])
    expect(result.unit?.total).toBe(160)
    expect(result.unit?.costBasis).toBe(150)
  })

  it('returns null for a mode when an ingredient has no supply', () => {
    const missing = model({
      recipes: recipeModel.recipes,
      lots: [lot(200, 1, 10, 10)],
    })
    const result = priceCraft(missing, 100, false, 2, {
      includeVendors: false,
      qualityOverrides: {},
    })

    expect(result.optimal).toBeNull()
    expect(result.unit).toBeNull()
  })

  it('returns both null when there is no recipe', () => {
    const result = priceCraft(model(), 100, false, 1, {
      includeVendors: false,
      qualityOverrides: {},
    })

    expect(result.needed).toBe(1)
    expect(result.optimal).toBeNull()
    expect(result.unit).toBeNull()
  })

  it('uses the deterministic first HQ-capable recipe when multiple exist', () => {
    const multi = model({
      recipes: [
        {
          id: 1,
          resultItemId: 100,
          yield: 1,
          canHq: false,
          ingredients: [{ itemId: 200, amount: 1 }],
        },
        {
          id: 2,
          resultItemId: 100,
          yield: 1,
          canHq: true,
          ingredients: [{ itemId: 300, amount: 1 }],
        },
      ],
      lots: [lot(200, 1, 10, 1), lot(300, 1, 20, 1)],
    })
    const result = priceCraft(multi, 100, false, 1, {
      includeVendors: false,
      qualityOverrides: {},
    })

    expect(result.optimal?.total).toBe(20)
    expect(result.optimal?.lots.map((entry) => entry.itemId)).toEqual([300])
  })
})

describe('combineCraftVariant', () => {
  const pricedLot = (itemId: number, quantity: number, unitPrice: number) => {
    const total = quantity * unitPrice
    return {
      itemId,
      worldId: 1,
      world: 'Chaos One',
      quantity,
      unitPrice,
      lineTotal: total,
      tax: 0,
      total,
      vendor: false,
    }
  }
  const buy = (
    itemId: number,
    needed: number,
    unitPrice: number,
    quantity = needed,
  ): SkuBuyPrice => {
    const variant = {
      mode: 'optimal' as const,
      lots: [pricedLot(itemId, quantity, unitPrice)],
      units: quantity,
      total: quantity * unitPrice,
      average: unitPrice,
    }
    return { needed, optimal: variant, unit: variant }
  }
  const craft = (
    itemId: number,
    needed: number,
    total: number,
    costBasis: number,
  ): SkuCraftPrice => {
    const variant = {
      mode: 'optimal' as const,
      lots: [pricedLot(itemId, needed, total / needed)],
      total,
      costBasis,
    }
    return { needed, optimal: variant, unit: variant }
  }

  it('sums BUY children totals, lots and cost basis', () => {
    const result = combineCraftVariant('optimal', [
      { mode: 'BUY', requiredQuantity: 3, buy: buy(10, 3, 50, 5), craft: null },
      { mode: 'BUY', requiredQuantity: 2, buy: buy(20, 2, 100), craft: null },
    ])

    expect(result).not.toBeNull()
    expect(result?.mode).toBe('optimal')
    expect(result?.total).toBe(450)
    expect(result?.costBasis).toBe(3 * 50 + 2 * 100)
    expect(result?.lots).toHaveLength(2)
    expect(result?.lots.map((entry) => entry.itemId)).toEqual([10, 20])
  })

  it('uses the child craft variant when the child mode is CRAFT', () => {
    const children = [
      { mode: 'BUY' as const, requiredQuantity: 1, buy: buy(10, 1, 200), craft: null },
      {
        mode: 'CRAFT' as const,
        requiredQuantity: 1,
        buy: buy(20, 1, 200),
        craft: craft(20, 1, 80, 70),
      },
    ]

    const result = combineCraftVariant('optimal', children)
    expect(result?.total).toBe(280)
    expect(result?.costBasis).toBe(270)
    expect(result?.lots.map((entry) => entry.itemId)).toEqual([10, 20])

    children[1].mode = 'BUY'
    expect(combineCraftVariant('optimal', children)?.total).toBe(400)
  })

  it('treats AUTO children as buy like BUY children', () => {
    const result = combineCraftVariant('optimal', [
      { mode: 'AUTO', requiredQuantity: 2, buy: buy(10, 2, 50), craft: craft(10, 2, 20, 15) },
    ])

    expect(result?.total).toBe(100)
    expect(result?.lots.map((entry) => entry.itemId)).toEqual([10])
  })

  it('respects the selected mode when picking each child variant', () => {
    const unit = {
      mode: 'unit' as const,
      lots: [pricedLot(10, 1, 90)],
      units: 1,
      total: 90,
      average: 90,
    }
    const optimal = {
      mode: 'optimal' as const,
      lots: [pricedLot(10, 1, 50)],
      units: 1,
      total: 50,
      average: 50,
    }
    const result = combineCraftVariant('unit', [
      { mode: 'BUY', requiredQuantity: 1, buy: { needed: 1, optimal, unit }, craft: null },
    ])
    expect(result?.total).toBe(90)
    expect(result?.mode).toBe('unit')
  })

  it('returns null when a chosen variant is missing', () => {
    expect(
      combineCraftVariant('optimal', [
        { mode: 'BUY', requiredQuantity: 1, buy: buy(10, 1, 50), craft: null },
        {
          mode: 'CRAFT',
          requiredQuantity: 1,
          buy: buy(20, 1, 50),
          craft: { needed: 1, optimal: null, unit: null },
        },
      ]),
    ).toBeNull()

    const missingBuy: SkuBuyPrice = { needed: 1, optimal: null, unit: null }
    expect(
      combineCraftVariant('optimal', [
        { mode: 'BUY', requiredQuantity: 1, buy: missingBuy, craft: null },
      ]),
    ).toBeNull()
  })

  it('returns a zero variant for no children', () => {
    expect(combineCraftVariant('unit', [])).toEqual({
      mode: 'unit',
      lots: [],
      total: 0,
      costBasis: 0,
    })
  })
})
