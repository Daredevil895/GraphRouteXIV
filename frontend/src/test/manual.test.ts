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
  seedManualChoices,
  variantTotal,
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

  it('uses the target lock for an ingredient that is also a target', () => {
    const tree = buildManualTree(
      baseModel(),
      basePlan(),
      [target, { itemId: 200, quantity: 1, lock: 'BUY', quality: 'NQ' }],
      {},
    )

    const nested = tree[0].children[0]
    expect(nested.itemId).toBe(200)
    expect(nested.mode).toBe('BUY')
    expect(tree[1].mode).toBe('BUY')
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

  it('includes every direct ingredient in the request item ids', () => {
    const ids = collectManualItemIds(recipeViewModel(), basePlan(), [target])

    expect([...ids].sort((left, right) => left - right)).toEqual([100, 200, 300])
    expect(ids.has(300)).toBe(true)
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

  it('defaults to CRAFT targets and BUY children before the first plan', () => {
    const tree = buildManualTree(baseModel(), null, [target], {})

    expect(tree[0].name).toBe('Target')
    expect(tree[0].mode).toBe('CRAFT')
    expect(tree[0].requiredQuantity).toBe(3)
    expect(tree[0].children).toHaveLength(1)
    expect(tree[0].children[0].itemId).toBe(200)
    expect(tree[0].children[0].mode).toBe('BUY')
    // 2 per target run × ceil(3 / 1) runs.
    expect(tree[0].children[0].requiredQuantity).toBe(6)

    const bought = buildManualTree(baseModel(), null, [{ ...target, lock: 'BUY' }], {})
    expect(bought[0].mode).toBe('BUY')
    expect(bought[0].children).toEqual([])

    const crafted = buildManualTree(baseModel(), null, [target], {}, { 200: 'CRAFT' })
    expect(crafted[0].children[0].mode).toBe('CRAFT')
  })

  it('collects the pre-plan tree item ids without a plan', () => {
    const ids = collectManualItemIds(recipeViewModel(), null, [target])

    expect([...ids].sort((left, right) => left - right)).toEqual([100, 200, 300])
  })

  it('seeds target locks and subcraft choices from the plan', () => {
    const seed = seedManualChoices(baseModel(), basePlan(), [target], {})

    expect(seed.targetLocks).toEqual({ 100: 'CRAFT' })
    expect(seed.choices).toEqual({ 200: 'CRAFT' })
  })
})

describe('variantTotal', () => {
  const variants = {
    optimal: { total: 120 },
    unit: { total: 90 },
  }

  it('picks the total for the selected variant', () => {
    expect(variantTotal(variants, 'optimal')).toBe(120)
    expect(variantTotal(variants, 'unit')).toBe(90)
  })

  it('returns null when the selected variant has no offers', () => {
    expect(variantTotal({ optimal: null, unit: { total: 90 } }, 'optimal')).toBeNull()
    expect(variantTotal({ optimal: { total: 120 }, unit: null }, 'unit')).toBeNull()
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
