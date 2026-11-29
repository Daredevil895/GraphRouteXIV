import { describe, expect, it } from 'vitest'

import type {
  PlanModelResponse,
  PlanOption,
  Quality,
} from '../api/types'
import {
  buildManualTree,
  estimateBuy,
  estimateCraftCost,
  seedManualChoices,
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
