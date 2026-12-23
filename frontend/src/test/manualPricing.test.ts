import { describe, expect, it } from 'vitest'

import type {
  PlanModelLot,
  PlanModelRecipe,
  PlanModelResponse,
  PlanModelWorld,
} from '../api/types'
import type { ManualMode, ManualNode } from '../lib/manual'
import { computeManualRowPrices, manualSkuKey } from '../lib/manualPricing'

const worlds: PlanModelWorld[] = [
  { id: 1, name: 'Home', dataCenterId: 'Chaos', physicalDc: 'Europe', region: 'EU' },
  { id: 2, name: 'Route', dataCenterId: 'Light', physicalDc: 'Europe', region: 'EU' },
  { id: 3, name: 'Away', dataCenterId: 'Light', physicalDc: 'Europe', region: 'EU' },
]

function model(overrides: Partial<PlanModelResponse> = {}): PlanModelResponse {
  return {
    pricesAsOf: '2026-11-30T00:00:00.000Z',
    homeWorldId: 1,
    maxMoves: 0,
    marketTaxPercent: 0,
    worlds,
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

function recipe(
  id: number,
  resultItemId: number,
  ingredients: Array<{ itemId: number; amount: number }>,
  yieldQuantity = 1,
): PlanModelRecipe {
  return { id, resultItemId, yield: yieldQuantity, canHq: true, ingredients }
}

function node(
  itemId: number,
  requiredQuantity: number,
  mode: ManualMode,
  options: { hq?: boolean; craftable?: boolean; children?: ManualNode[] } = {},
): ManualNode {
  return {
    itemId,
    name: `#${itemId}`,
    hq: options.hq ?? false,
    requiredQuantity,
    craftable: options.craftable ?? false,
    craftUnavailableBecauseHq: false,
    mode,
    children: options.children ?? [],
  }
}

function compute(
  m: PlanModelResponse,
  tree: ManualNode[],
  extra: Partial<Parameters<typeof computeManualRowPrices>[0]> = {},
) {
  return computeManualRowPrices({
    model: m,
    plan: null,
    tree,
    qualityOverrides: {},
    manualChoices: {},
    includeVendors: false,
    ...extra,
  })
}

describe('computeManualRowPrices pooled demand', () => {
  it('pools a shared direct ingredient across targets and prices it once', () => {
    const m = model({
      recipes: [
        recipe(1, 100, [{ itemId: 200, amount: 1 }]),
        recipe(2, 101, [{ itemId: 200, amount: 1 }]),
      ],
      lots: [lot(200, 1, 100, 2), lot(200, 1, 10000, 8)],
    })
    const tree = [
      node(100, 2, 'CRAFT', {
        craftable: true,
        children: [node(200, 2, 'BUY')],
      }),
      node(101, 8, 'CRAFT', {
        craftable: true,
        children: [node(200, 8, 'BUY')],
      }),
    ]

    const prices = compute(m, tree)
    const sharedKey = manualSkuKey(200, false)
    const shared = prices.get(sharedKey)!

    expect(shared.poolQuantity).toBe(10)
    expect(shared.buy.optimal.total).toBe(80200)
    expect(shared.buy.optimal.lots.map((entry) => entry.quantity)).toEqual([2, 8])
    expect(prices.size).toBe(3)
    expect(prices.get(manualSkuKey(100, false))!.craft.optimal.total).toBe(16040)
    expect(prices.get(manualSkuKey(101, false))!.craft.optimal.total).toBe(64160)
  })
})

describe('computeManualRowPrices buy and craft options', () => {
  it('populates buy and craft for both variants and keeps optimal/unit separate', () => {
    const m = model({
      recipes: [recipe(1, 300, [{ itemId: 400, amount: 1 }])],
      lots: [
        lot(300, 1, 100, 5),
        lot(300, 2, 120, 2),
        lot(300, 1, 300, 1),
        lot(400, 1, 100, 6),
      ],
    })
    const prices = compute(m, [node(300, 6, 'BUY', { craftable: true })])
    const row = prices.get(manualSkuKey(300, false))!

    expect(row.poolQuantity).toBe(6)
    expect(row.buy.optimal.total).toBe(740)
    expect(row.buy.unit.total).toBe(800)
    expect(row.craft.optimal.total).toBe(600)
    expect(row.craft.unit.total).toBe(600)
    expect(row.craft.optimal.lots).toEqual([])
    expect(row.craft.optimal.sources).toEqual(['Home'])
  })

  it('returns null totals and empty arrays when offers are missing', () => {
    const m = model({
      recipes: [recipe(1, 500, [{ itemId: 600, amount: 1 }])],
    })
    const prices = compute(m, [node(500, 1, 'BUY', { craftable: true })])
    const row = prices.get(manualSkuKey(500, false))!

    for (const option of [
      row.buy.optimal,
      row.buy.unit,
      row.craft.optimal,
      row.craft.unit,
    ]) {
      expect(option).toEqual({ total: null, lots: [], sources: [], newWorlds: 0 })
    }
  })
})

describe('computeManualRowPrices craft cascade', () => {
  it('uses child craft ingredients when the child is CRAFT and buys it when BUY', () => {
    const m = model({
      recipes: [
        recipe(1, 100, [{ itemId: 200, amount: 1 }]),
        recipe(2, 200, [{ itemId: 300, amount: 1 }]),
      ],
      lots: [lot(200, 1, 1000, 1), lot(300, 1, 2, 1)],
    })

    const crafted = compute(m, [
      node(100, 1, 'CRAFT', {
        craftable: true,
        children: [node(200, 1, 'CRAFT', { craftable: true })],
      }),
    ])
    expect(crafted.get(manualSkuKey(100, false))!.craft.optimal.total).toBe(2)
    expect(crafted.get(manualSkuKey(200, false))!.craft.optimal.total).toBe(2)

    const bought = compute(m, [
      node(100, 1, 'CRAFT', {
        craftable: true,
        children: [node(200, 1, 'BUY', { craftable: true })],
      }),
    ])
    expect(bought.get(manualSkuKey(100, false))!.craft.optimal.total).toBe(1000)
  })
})

describe('computeManualRowPrices craft preview scenarios', () => {
  const m = model({
    recipes: [
      recipe(1, 100, [{ itemId: 200, amount: 1 }]),
      recipe(2, 200, [{ itemId: 300, amount: 2 }]),
    ],
    lots: [
      lot(200, 1, 50, 6),
      lot(300, 1, 10, 3),
      lot(300, 1, 20, 12),
    ],
  })
  const tree = (childMode: ManualMode): ManualNode[] => [
    node(100, 6, 'CRAFT', {
      craftable: true,
      children: [node(200, 6, childMode, { craftable: true })],
    }),
    node(300, 3, 'BUY'),
  ]

  it('keeps a BUY child buy and craft options identical to its CRAFT mode', () => {
    const crafted = compute(m, tree('CRAFT')).get(manualSkuKey(200, false))!
    const bought = compute(m, tree('BUY')).get(manualSkuKey(200, false))!

    expect(bought.buy.optimal.total).toBe(crafted.buy.optimal.total)
    expect(bought.buy.unit.total).toBe(crafted.buy.unit.total)
    expect(bought.craft.optimal.total).toBe(crafted.craft.optimal.total)
    expect(bought.craft.unit.total).toBe(crafted.craft.unit.total)
    expect(bought.buy.optimal.total).toBe(300)
    expect(bought.craft.optimal.total).toBe(216)
  })

  it('prices BUY child craft ingredients against base plus scenario demand', () => {
    const bought = compute(m, tree('BUY')).get(manualSkuKey(200, false))!

    // Ingredient pool: base 3 + child recipe need 12 = 15; 30 + 240 = 270.
    // Proportional share: 12 * 270 / 15 = 216 (unadjusted base pool gives 120).
    expect(bought.craft.optimal.total).toBe(216)
    expect(bought.craft.unit.total).toBe(216)
    expect(bought.craft.optimal.sources).toEqual(['Home'])
  })
})

describe('computeManualRowPrices route-aware sourcing', () => {
  const m = model({
    lots: [
      lot(10, 3, 50, 1),
      lot(10, 2, 100, 1),
      lot(20, 3, 70, 1),
      lot(30, 2, 100, 1),
      lot(30, 3, 120, 1),
    ],
  })
  const tree = [
    node(10, 1, 'BUY'),
    node(20, 1, 'BUY'),
    node(30, 2, 'BUY'),
  ]

  it('uses only in-route lots before falling back globally', () => {
    const prices = compute(m, tree, { routeWorldIds: new Set([2]) })
    const routed = prices.get(manualSkuKey(10, false))!.buy.optimal

    expect(routed.total).toBe(100)
    expect(routed.sources).toEqual(['Route'])
    expect(routed.newWorlds).toBe(0)
    expect(routed.lots.map((entry) => entry.worldId)).toEqual([2])
  })

  it('falls back globally and counts outside-route worlds when no route offers exist', () => {
    const prices = compute(m, tree, { routeWorldIds: new Set([2]) })
    const fallback = prices.get(manualSkuKey(20, false))!.buy.optimal

    expect(fallback.total).toBe(70)
    expect(fallback.sources).toEqual(['Away'])
    expect(fallback.newWorlds).toBe(1)
  })

  it('counts every market world as outside for an empty route set', () => {
    const prices = compute(m, tree, { routeWorldIds: new Set<number>() })
    const fallback = prices.get(manualSkuKey(20, false))!.buy.optimal

    expect(fallback.total).toBe(70)
    expect(fallback.newWorlds).toBe(1)
  })

  it('uses all eligible worlds with no route and reports zero new worlds', () => {
    const prices = compute(m, tree, { routeWorldIds: null })
    const shared = prices.get(manualSkuKey(30, false))!.buy.optimal

    expect(shared.total).toBe(220)
    expect(shared.sources.sort()).toEqual(['Away', 'Route'])
    expect(shared.newWorlds).toBe(0)
  })
})
