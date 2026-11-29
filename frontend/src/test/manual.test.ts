import { describe, expect, it } from 'vitest'

import type {
  PlanModelResponse,
  PlanOption,
  Quality,
} from '../api/types'
import {
  applyManualSeed,
  buildManualTree,
  collectManualItemIds,
  estimateBuy,
  estimateBuyForPlan,
  estimateCraftCost,
  seedManualChoices,
  storeComparison,
  type ManualBuyContext,
  type ManualComparisonState,
  type ManualSeed,
  type ManualTargetInput,
} from '../lib/manual'

function baseModel(): PlanModelResponse {
  return {
    pricesAsOf: '2026-11-29T00:00:00.000Z',
    homeWorldId: 39,
    maxMoves: 4,
    worlds: [{ id: 39, name: 'Omega', dataCenterId: 'EU', physicalDc: 'Chaos', region: 'EU' }],
    items: [
      { itemId: 100, name: 'Target', canBeHq: true },
      { itemId: 200, name: 'Sub', canBeHq: true },
      { itemId: 300, name: 'Raw A', canBeHq: false },
      { itemId: 400, name: 'Raw B', canBeHq: true },
      { itemId: 500, name: 'No HQ', canBeHq: true },
    ],
    demands: [{ itemId: 100, name: 'Target', hq: true, quantity: 3 }],
    recipes: [
      {
        id: 1,
        resultItemId: 100,
        yield: 1,
        canHq: true,
        ingredients: [{ itemId: 200, amount: 2 }],
      },
      {
        id: 2,
        resultItemId: 200,
        yield: 2,
        canHq: true,
        ingredients: [
          { itemId: 300, amount: 3 },
          { itemId: 400, amount: 1 },
        ],
      },
      { id: 3, resultItemId: 500, yield: 1, canHq: false, ingredients: [] },
    ],
    lots: [
      { itemId: 100, worldId: 39, hq: true, pricePerUnit: 100, quantity: 10, total: 1000 },
      { itemId: 200, worldId: 39, hq: false, pricePerUnit: 10, quantity: 50, total: 500 },
      { itemId: 200, worldId: 39, hq: true, pricePerUnit: 20, quantity: 50, total: 1000 },
      { itemId: 400, worldId: 39, hq: false, pricePerUnit: 4, quantity: 50, total: 200 },
    ],
    vendors: [],
    vendorPrices: { 300: 2, 400: 1 },
    warnings: [],
  }
}

function basePlan(): PlanOption {
  return {
    moves: 0,
    totalCost: 100,
    purchases: [],
    crafts: [
      {
        itemId: 100,
        itemName: 'Target',
        recipeId: 1,
        hq: true,
        runs: 3,
        yield: 1,
        produced: 3,
        ingredients: [{ itemId: 200, itemName: 'Sub', amount: 2 }],
      },
      {
        itemId: 200,
        itemName: 'Sub',
        recipeId: 2,
        hq: false,
        runs: 3,
        yield: 2,
        produced: 6,
        ingredients: [
          { itemId: 300, itemName: 'Raw A', amount: 3 },
          { itemId: 400, itemName: 'Raw B', amount: 1 },
        ],
      },
    ],
    leftovers: [],
    worlds: ['Omega'],
  }
}

const target: ManualTargetInput = {
  itemId: 100,
  quantity: 3,
  lock: 'AUTO',
  quality: 'HQ',
}

/** Base model whose target recipe also consumes the raw item 300 directly. */
function recipeViewModel(): PlanModelResponse {
  const model = baseModel()
  model.recipes = model.recipes.map((recipe) =>
    recipe.resultItemId === 100
      ? {
          ...recipe,
          ingredients: [
            { itemId: 200, amount: 2 },
            { itemId: 300, amount: 1 },
          ],
        }
      : recipe,
  )
  return model
}

const WORLDS: PlanModelResponse['worlds'] = [
  { id: 39, name: 'Omega', dataCenterId: 'EU', physicalDc: 'Chaos', region: 'EU' },
  { id: 40, name: 'Alpha', dataCenterId: 'EU', physicalDc: 'Chaos', region: 'EU' },
  { id: 41, name: 'Beta', dataCenterId: 'EU', physicalDc: 'Chaos', region: 'EU' },
]

/** Model with three worlds and empty market data by default. */
function worldModel(overrides: Partial<PlanModelResponse> = {}): PlanModelResponse {
  return {
    ...baseModel(),
    worlds: WORLDS,
    lots: [],
    vendors: [],
    vendorPrices: {},
    ...overrides,
  }
}

function lot(
  itemId: number,
  worldId: number,
  pricePerUnit: number,
  quantity: number,
  hq = false,
): PlanModelResponse['lots'][number] {
  return { itemId, worldId, hq, pricePerUnit, quantity, total: pricePerUnit * quantity }
}

function planWith(worlds: string[]): PlanOption {
  return { ...basePlan(), worlds }
}

function buyContext(worlds: string[], includeVendors = false): ManualBuyContext {
  return { plan: planWith(worlds), homeWorldName: 'Omega', includeVendors }
}

describe('manual tree builder', () => {
  it('shows only the target and its direct subcrafts', () => {
    const tree = buildManualTree(baseModel(), basePlan(), [target], {})

    expect(tree).toHaveLength(1)
    expect(tree[0].itemId).toBe(100)
    expect(tree[0].children.map((node) => node.itemId)).toEqual([200])

    const levelThree = tree[0].children[0].children
    expect(levelThree).toHaveLength(0)
    const allIds = tree.flatMap((node) => [node.itemId, ...node.children.map((child) => child.itemId)])
    expect(allIds).not.toContain(300)
    expect(allIds).not.toContain(400)
  })

  it('shows a raw direct ingredient as a buy-only leaf with its quantity', () => {
    const tree = buildManualTree(recipeViewModel(), basePlan(), [target], {})

    expect(tree[0].children.map((node) => node.itemId)).toEqual([200, 300])

    const raw = tree[0].children[1]
    expect(raw).toEqual({
      itemId: 300,
      name: 'Raw A',
      hq: false,
      // 1 per target run × 3 runs from the plan.
      requiredQuantity: 3,
      craftable: false,
      craftUnavailableBecauseHq: false,
      mode: 'BUY',
      children: [],
    })
  })

  it('applies quality overrides to a raw ingredient without making it craftable', () => {
    const tree = buildManualTree(recipeViewModel(), basePlan(), [target], {
      300: 'HQ',
    })
    const raw = tree[0].children[1]

    expect(raw.hq).toBe(true)
    expect(raw.craftable).toBe(false)
    expect(raw.craftUnavailableBecauseHq).toBe(false)
    expect(raw.mode).toBe('BUY')
  })

  it('keeps raw and craft ingredients below level two hidden', () => {
    const tree = buildManualTree(recipeViewModel(), basePlan(), [target], {})
    const ids = tree.flatMap((node) => [
      node.itemId,
      ...node.children.flatMap((child) => [
        child.itemId,
        ...child.children.map((grandchild) => grandchild.itemId),
      ]),
    ])

    expect(ids).toEqual([100, 200, 300])
    // 400 is a level-three ingredient of the 200 subcraft.
    expect(ids).not.toContain(400)
    expect(tree[0].children[0].children).toEqual([])
  })

  it('keeps a bought target childless even with raw ingredients in its recipe', () => {
    const tree = buildManualTree(
      recipeViewModel(),
      basePlan(),
      [{ ...target, lock: 'BUY' }],
      {},
    )

    expect(tree[0].mode).toBe('BUY')
    expect(tree[0].children).toEqual([])
  })

  it('keeps raw direct ingredients out of the request item ids', () => {
    const ids = collectManualItemIds(recipeViewModel(), basePlan(), [target])

    expect([...ids].sort((left, right) => left - right)).toEqual([100, 200])
    expect(ids.has(300)).toBe(false)
  })

  it('uses the plan runs and recipe yield for required quantities', () => {
    const tree = buildManualTree(baseModel(), basePlan(), [target], {})

    expect(tree[0].requiredQuantity).toBe(3)
    // 2 per target run × 3 runs from the plan.
    expect(tree[0].children[0].requiredQuantity).toBe(6)
  })

  it('falls back to ceil(quantity / yield) when the plan has no craft entry', () => {
    const plan: PlanOption = { ...basePlan(), crafts: [] }
    const tree = buildManualTree(baseModel(), plan, [{ ...target, lock: 'CRAFT' }], {})

    expect(tree[0].requiredQuantity).toBe(3)
    // Parent recipe yield is 1, so 3 runs → 6 subcraft units.
    expect(tree[0].children[0].requiredQuantity).toBe(6)
  })

  it('does not show subcrafts for a target that is bought', () => {
    const tree = buildManualTree(baseModel(), basePlan(), [{ ...target, lock: 'BUY' }], {})

    expect(tree[0].mode).toBe('BUY')
    expect(tree[0].children).toEqual([])
  })

  it('marks an HQ-impossible subcraft as buy-only', () => {
    const model = baseModel()
    model.recipes = model.recipes.map((recipe) =>
      recipe.resultItemId === 200 ? { ...recipe, canHq: false } : recipe,
    )
    const tree = buildManualTree(
      model,
      basePlan(),
      [{ ...target, lock: 'CRAFT' }],
      { 200: 'HQ' } as Record<number, Quality>,
    )
    const child = tree[0].children[0]

    expect(child.hq).toBe(true)
    expect(child.craftable).toBe(false)
    expect(child.craftUnavailableBecauseHq).toBe(true)
    expect(child.mode).toBe('BUY')
  })

  it('marks an HQ target as buy-only when no HQ-capable recipe exists', () => {
    const target500: ManualTargetInput = {
      itemId: 500,
      quantity: 2,
      lock: 'CRAFT',
      quality: 'HQ',
    }
    const tree = buildManualTree(baseModel(), basePlan(), [target500], {})
    const node = tree[0]

    expect(node.craftable).toBe(false)
    expect(node.craftUnavailableBecauseHq).toBe(true)
    expect(node.mode).toBe('BUY')
    expect(node.children).toHaveLength(0)
  })

  it('reads target locks and subcraft choices, coercing impossible crafts to BUY', () => {
    const locked: ManualTargetInput = { ...target, lock: 'CRAFT' }
    const tree = buildManualTree(
      baseModel(),
      basePlan(),
      [locked],
      { 200: 'HQ' } as Record<number, Quality>,
      { 200: 'BUY' },
    )

    expect(tree[0].mode).toBe('CRAFT')
    // The subcraft is forced to HQ by the quality override but only has an
    // HQ-capable recipe here, so BUY wins from the explicit choice.
    expect(tree[0].children[0].hq).toBe(true)
    expect(tree[0].children[0].mode).toBe('BUY')
  })

  it('seeds target locks and subcraft choices from the plan', () => {
    const seed = seedManualChoices(baseModel(), basePlan(), [target], {})

    expect(seed.targetLocks).toEqual({ 100: 'CRAFT' })
    expect(seed.choices).toEqual({ 200: 'CRAFT' })
  })
})

describe('applyManualSeed', () => {
  it('fills only AUTO target locks and keeps explicit choices', () => {
    const targets: ManualTargetInput[] = [
      { ...target, lock: 'AUTO' },
      { itemId: 200, quantity: 1, lock: 'BUY', quality: 'NQ' },
      { itemId: 300, quantity: 1, lock: 'CRAFT', quality: 'NQ' },
    ]
    const seed: ManualSeed = {
      targetLocks: { 100: 'CRAFT', 200: 'CRAFT', 300: 'BUY' },
      choices: { 200: 'CRAFT' },
    }

    const merged = applyManualSeed(targets, { 200: 'BUY' }, seed)

    expect(merged.targets.map((entry) => entry.lock)).toEqual(['CRAFT', 'BUY', 'CRAFT'])
    expect(merged.manualChoices).toEqual({ 200: 'BUY' })
  })

  it('adds seeded subcraft choices but never overrides explicit ones', () => {
    const merged = applyManualSeed([target], { 200: 'BUY' }, {
      targetLocks: { 100: 'CRAFT' },
      choices: { 200: 'CRAFT', 300: 'CRAFT' },
    })

    expect(merged.manualChoices).toEqual({ 200: 'BUY', 300: 'CRAFT' })
  })
})

describe('manual price estimates', () => {
  it('picks the cheapest lot or vendor price for the quality', () => {
    const model = baseModel()

    expect(estimateBuy(model, 200, false)).toBe(10)
    // HQ lot is 20 gil plus 5% tax (floor(20 * 5 / 100) = 1).
    expect(estimateBuy(model, 200, true)).toBe(21)
    // Raw B has a 4 gil lot but a 1 gil untaxed vendor price.
    expect(estimateBuy(model, 400, false)).toBe(1)
    expect(estimateBuy(model, 300, false)).toBe(2)
    expect(estimateBuy(model, 9999, false)).toBeNull()
  })

  it('adds the market tax to lot buys but not to NPC vendor buys', () => {
    const model = baseModel()

    // 100 gil lot + 5% tax.
    expect(estimateBuy(model, 100, true)).toBe(105)
    // 300 comes only from an NPC vendor price map and stays untaxed.
    expect(estimateBuy(model, 300, false)).toBe(2)

    const lowerTax = { ...baseModel(), marketTaxPercent: 3 }
    expect(estimateBuy(lowerTax, 100, true)).toBe(103)
  })

  it('recurses through recipes and picks the cheaper ingredient source', () => {
    const model = baseModel()

    // 200 needs 9×Raw A (2 gil) + 3×Raw B (1 gil) = 18 + 3 = 21.
    expect(estimateCraftCost(model, 200, false, 6, {})).toBe(21)
    // Buying 6 × 200 at 10 gil would cost 60, so the target crafts for 21.
    expect(estimateCraftCost(model, 100, true, 3, {})).toBe(21)
  })

  it('returns null when an ingredient has neither supply nor a recipe', () => {
    const model: PlanModelResponse = {
      ...baseModel(),
      lots: [],
      vendors: [],
      vendorPrices: {},
    }

    expect(estimateCraftCost(model, 100, true, 1, {})).toBeNull()
  })

  it('handles a diamond recipe without exponential recursion', () => {
    const model: PlanModelResponse = {
      ...baseModel(),
      items: [],
      demands: [],
      vendors: [],
      vendorPrices: {},
      recipes: [
        {
          id: 10,
          resultItemId: 1000,
          yield: 1,
          canHq: true,
          ingredients: [
            { itemId: 1001, amount: 1 },
            { itemId: 1002, amount: 1 },
          ],
        },
        {
          id: 11,
          resultItemId: 1001,
          yield: 1,
          canHq: true,
          ingredients: [{ itemId: 1003, amount: 1 }],
        },
        {
          id: 12,
          resultItemId: 1002,
          yield: 1,
          canHq: true,
          ingredients: [{ itemId: 1003, amount: 1 }],
        },
      ],
      lots: [
        { itemId: 1003, worldId: 39, hq: false, pricePerUnit: 5, quantity: 10, total: 50 },
      ],
    }

    // Both branches share the leaf: 5 + 5.
    expect(estimateCraftCost(model, 1000, false, 1, {})).toBe(10)
  })

  it('returns null for a cycle with no supply and a finite cost when a buy breaks it', () => {
    const recipes = [
      {
        id: 20,
        resultItemId: 2000,
        yield: 1,
        canHq: true,
        ingredients: [{ itemId: 2001, amount: 1 }],
      },
      {
        id: 21,
        resultItemId: 2001,
        yield: 1,
        canHq: true,
        ingredients: [{ itemId: 2000, amount: 1 }],
      },
    ]
    const empty: PlanModelResponse = {
      ...baseModel(),
      items: [],
      demands: [],
      recipes,
      lots: [],
      vendors: [],
      vendorPrices: {},
    }
    expect(estimateCraftCost(empty, 2000, false, 1, {})).toBeNull()

    const withBuy: PlanModelResponse = {
      ...empty,
      lots: [
        { itemId: 2000, worldId: 39, hq: false, pricePerUnit: 7, quantity: 10, total: 70 },
      ],
    }
    expect(estimateCraftCost(withBuy, 2000, false, 1, {})).toBe(7)
  })
})

describe('plan-pinned quick prices', () => {
  it('uses the plan worlds before the globally cheapest world', () => {
    const model = worldModel({
      lots: [
        lot(700, 39, 100, 10), // Omega: plan world via home world.
        lot(700, 40, 120, 10), // Alpha: plan world.
        lot(700, 41, 80, 10), // Beta: cheaper, but outside the plan.
      ],
    })

    const estimate = estimateBuyForPlan(model, 700, false, 5, buyContext(['Alpha']))

    // Whole Omega lot: 1000 + 5% tax, not 5 × 80 from Beta.
    expect(estimate.total).toBe(1050)
    expect(estimate.unit).toBe(210)
    expect(estimate.outsideWorlds).toBe(false)
    expect(estimate.worlds).toEqual(['Omega'])
  })

  it('falls back to outside worlds and flags it when plan worlds lack quantity', () => {
    const model = worldModel({
      lots: [lot(701, 40, 10, 2), lot(701, 41, 12, 10)],
    })

    const estimate = estimateBuyForPlan(model, 701, false, 5, buyContext(['Alpha']))

    // Alpha: 20 + 1 tax, then the Beta lot: 120 + 6 tax.
    expect(estimate.total).toBe(147)
    expect(estimate.unit).toBe(147 / 5)
    expect(estimate.outsideWorlds).toBe(true)
    expect(estimate.worlds).toEqual(['Alpha', 'Beta'])
  })

  it('uses an untaxed NPC vendor only for NQ when vendors are enabled', () => {
    const model = worldModel({ vendorPrices: { 702: 5 } })

    const nq = estimateBuyForPlan(model, 702, false, 4, buyContext([], true))
    expect(nq).toEqual({ total: 20, unit: 5, outsideWorlds: false, worlds: ['NPC'] })

    const disabled = estimateBuyForPlan(model, 702, false, 4, buyContext([], false))
    expect(disabled.total).toBeNull()

    // Vendors never supply HQ.
    const hq = estimateBuyForPlan(model, 702, true, 4, buyContext([], true))
    expect(hq.total).toBeNull()
  })

  it('returns a null total when nothing can cover the quantity', () => {
    const estimate = estimateBuyForPlan(worldModel(), 703, false, 3, buyContext([], true))

    expect(estimate).toEqual({
      total: null,
      unit: null,
      outsideWorlds: false,
      worlds: [],
    })
  })

  it('buys whole lots, so the total can exceed unit price times quantity', () => {
    const model = worldModel({ lots: [lot(704, 39, 40, 10)] })

    const estimate = estimateBuyForPlan(model, 704, false, 3, buyContext(['Omega']))

    // The 10-unit lot costs 400 + 20 tax even though only 3 are needed.
    expect(estimate.total).toBe(420)
    expect(estimate.unit).toBe(140)
    expect(estimate.worlds).toEqual(['Omega'])
  })

  it('clamps malformed quantities to at least one unit without NaN', () => {
    const model = worldModel({ lots: [lot(705, 39, 7, 1)] })

    for (const quantity of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      const estimate = estimateBuyForPlan(model, 705, false, quantity, buyContext(['Omega']))
      expect(estimate.total).toBe(7)
      expect(estimate.unit).toBe(7)
    }
  })

  it('orders equal lots deterministically regardless of input order', () => {
    const forward = worldModel({ lots: [lot(706, 39, 10, 5), lot(706, 40, 10, 5)] })
    const reverse = worldModel({ lots: [lot(706, 40, 10, 5), lot(706, 39, 10, 5)] })

    const first = estimateBuyForPlan(forward, 706, false, 5, buyContext(['Alpha']))
    const second = estimateBuyForPlan(reverse, 706, false, 5, buyContext(['Alpha']))

    expect(first).toEqual(second)
    // The tie breaks to the lower world id, not the array order.
    expect(first.worlds).toEqual(['Omega'])
    expect(first.total).toBe(52) // 50 + floor(50 × 5 / 100).
  })

  it('prices every craft ingredient through the plan context, recursively', () => {
    const model = worldModel({
      recipes: [
        {
          id: 30,
          resultItemId: 900,
          yield: 1,
          canHq: true,
          ingredients: [{ itemId: 902, amount: 2 }],
        },
        {
          id: 31,
          resultItemId: 902,
          yield: 1,
          canHq: true,
          ingredients: [{ itemId: 901, amount: 1 }],
        },
      ],
      lots: [
        lot(901, 39, 10, 4), // Omega: plan world (home).
        lot(901, 41, 5, 100), // Beta: globally cheaper.
      ],
    })

    // 2 × 900 → 4 × 902 → 4 × 901; old global estimate uses 5 gil per unit.
    expect(estimateCraftCost(model, 900, false, 2, {})).toBe(20)

    // With the plan, the Omega lot is bought whole: 40 + 2 tax.
    expect(estimateCraftCost(model, 900, false, 2, {}, buyContext(['Omega']))).toBe(42)
  })

  it('keeps cycle and diamond guards with a plan context', () => {
    const diamond = worldModel({
      recipes: [
        {
          id: 40,
          resultItemId: 1000,
          yield: 1,
          canHq: true,
          ingredients: [
            { itemId: 1001, amount: 1 },
            { itemId: 1002, amount: 1 },
          ],
        },
        {
          id: 41,
          resultItemId: 1001,
          yield: 1,
          canHq: true,
          ingredients: [{ itemId: 1003, amount: 1 }],
        },
        {
          id: 42,
          resultItemId: 1002,
          yield: 1,
          canHq: true,
          ingredients: [{ itemId: 1003, amount: 1 }],
        },
      ],
      lots: [lot(1003, 39, 5, 10)],
    })

    // Each branch buys the whole 5-gil lot: 50 + 2 tax, twice.
    expect(estimateCraftCost(diamond, 1000, false, 1, {}, buyContext(['Omega']))).toBe(104)

    const cyclic = worldModel({
      recipes: [
        {
          id: 43,
          resultItemId: 2000,
          yield: 1,
          canHq: true,
          ingredients: [{ itemId: 2001, amount: 1 }],
        },
        {
          id: 44,
          resultItemId: 2001,
          yield: 1,
          canHq: true,
          ingredients: [{ itemId: 2000, amount: 1 }],
        },
      ],
      lots: [lot(2000, 39, 7, 10)],
    })

    // The cycle is cut and the buy of 2000 breaks it: 70 + 3 tax.
    expect(estimateCraftCost(cyclic, 2000, false, 1, {}, buyContext(['Omega']))).toBe(73)
  })
})

describe('storeComparison', () => {
  const stored: ManualComparisonState = {
    signature: 'old',
    map: {
      '100:NQ': { buy: 10, craft: 20 },
      '200:NQ': { buy: 30, craft: null },
    },
  }

  it('replaces the map when the signature changes', () => {
    const next = storeComparison(stored, 'new', '300:NQ', { buy: 40, craft: 50 })

    expect(next).toEqual({
      signature: 'new',
      map: { '300:NQ': { buy: 40, craft: 50 } },
    })
    // The previous state is left untouched.
    expect(stored.map['100:NQ']).toEqual({ buy: 10, craft: 20 })
  })

  it('starts a map from the first result when no signature was stored yet', () => {
    const next = storeComparison(
      { signature: null, map: {} },
      'first',
      '100:NQ',
      { buy: 1, craft: null },
    )

    expect(next).toEqual({ signature: 'first', map: { '100:NQ': { buy: 1, craft: null } } })
  })

  it('merges results for the same signature', () => {
    const next = storeComparison(stored, 'old', '300:NQ', {
      buy: 40,
      craft: null,
      error: 'infeasible',
    })

    expect(next).toEqual({
      signature: 'old',
      map: {
        '100:NQ': { buy: 10, craft: 20 },
        '200:NQ': { buy: 30, craft: null },
        '300:NQ': { buy: 40, craft: null, error: 'infeasible' },
      },
    })
    // New map object, previous one not mutated.
    expect(stored.map['300:NQ']).toBeUndefined()
  })

  it('overwrites the same key within the same signature', () => {
    const next = storeComparison(stored, 'old', '100:NQ', { buy: 11, craft: 22 })

    expect(next.map['100:NQ']).toEqual({ buy: 11, craft: 22 })
    expect(Object.keys(next.map)).toEqual(['100:NQ', '200:NQ'])
  })
})
