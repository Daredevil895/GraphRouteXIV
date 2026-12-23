import { describe, expect, it } from 'vitest'

import type { PlanModelResponse, Quality } from '../api/types'
import {
  buildManualLocks,
  buildManualTree,
  collectManualItemIds,
  findRecipe,
  stabilizeManualRecipes,
  variantTotal,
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
    demands: [{ itemId: 100, name: 'Target', hq: false, quantity: 3 }],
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
    lots: [],
    vendors: [],
    vendorPrices: {},
    warnings: [],
  }
}

function deepModel(): PlanModelResponse {
  const model = baseModel()
  model.items = [
    { itemId: 100, name: 'Root', canBeHq: true },
    { itemId: 200, name: 'Level 2', canBeHq: true },
    { itemId: 300, name: 'Level 3', canBeHq: true },
    { itemId: 400, name: 'Level 4', canBeHq: false },
  ]
  model.recipes = [
    {
      id: 10,
      resultItemId: 100,
      yield: 2,
      canHq: true,
      ingredients: [{ itemId: 200, amount: 2 }],
    },
    {
      id: 20,
      resultItemId: 200,
      yield: 3,
      canHq: true,
      ingredients: [{ itemId: 300, amount: 4 }],
    },
    {
      id: 30,
      resultItemId: 300,
      yield: 1,
      canHq: true,
      ingredients: [{ itemId: 400, amount: 1 }],
    },
  ]
  return model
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

describe('findRecipe', () => {
  it('picks the first HQ-capable recipe deterministically for HQ and NQ', () => {
    const model = baseModel()
    model.recipes = [
      {
        id: 41,
        resultItemId: 900,
        yield: 1,
        canHq: false,
        ingredients: [{ itemId: 1, amount: 1 }],
      },
      {
        id: 42,
        resultItemId: 900,
        yield: 1,
        canHq: true,
        ingredients: [{ itemId: 2, amount: 1 }],
      },
      {
        id: 43,
        resultItemId: 900,
        yield: 1,
        canHq: true,
        ingredients: [{ itemId: 3, amount: 1 }],
      },
    ]

    expect(findRecipe(model, 900, true)?.id).toBe(42)
    expect(findRecipe(model, 900, false)?.id).toBe(42)
    // Repeated lookups and tree building never switch recipe.
    expect(findRecipe(model, 900, false)?.id).toBe(42)
    const tree = buildManualTree(
      model,
      [{ itemId: 900, quantity: 1, lock: 'CRAFT', quality: 'NQ' }],
      {},
    )
    expect(tree[0].children.map((child) => child.itemId)).toEqual([2])
  })

  it('falls back to the first candidate for NQ and returns nothing for HQ when none is HQ-capable', () => {
    const model = baseModel()
    model.recipes = [
      {
        id: 51,
        resultItemId: 901,
        yield: 1,
        canHq: false,
        ingredients: [{ itemId: 1, amount: 1 }],
      },
      {
        id: 52,
        resultItemId: 901,
        yield: 1,
        canHq: false,
        ingredients: [{ itemId: 2, amount: 1 }],
      },
    ]

    expect(findRecipe(model, 901, false)?.id).toBe(51)
    expect(findRecipe(model, 901, true)).toBeUndefined()
    expect(findRecipe(model, 999, false)).toBeUndefined()
  })
})

describe('stabilizeManualRecipes', () => {
  it('keeps the deterministic recipe and removes the other candidate for a multi-recipe item', () => {
    const model = baseModel()
    const extra = {
      id: 99,
      resultItemId: 100,
      yield: 2,
      canHq: true,
      ingredients: [{ itemId: 400, amount: 1 }],
    }
    model.recipes = [...model.recipes, extra]

    const stabilized = stabilizeManualRecipes(model)

    expect(stabilized).not.toBe(model)
    expect(stabilized.recipes.filter((recipe) => recipe.resultItemId === 100)).toEqual([
      model.recipes[0],
    ])
    expect(stabilized.recipes.filter((recipe) => recipe.resultItemId !== 100)).toEqual(
      model.recipes.filter((recipe) => recipe.resultItemId !== 100 && recipe !== extra),
    )
    expect({ ...stabilized, recipes: model.recipes }).toEqual(model)
    expect(stabilizeManualRecipes(baseModel())).toBeDefined()
    const single = baseModel()
    expect(stabilizeManualRecipes(single)).toBe(single)
  })
})

describe('manual tree builder', () => {
  it('builds recursive levels 3+ with yield-aware quantities', () => {
    const tree = buildManualTree(
      deepModel(),
      [{ itemId: 100, quantity: 5, lock: 'CRAFT', quality: 'NQ' }],
      {},
    )

    expect(tree).toHaveLength(1)
    const root = tree[0]
    expect(root.itemId).toBe(100)
    expect(root.requiredQuantity).toBe(5)
    expect(root.mode).toBe('CRAFT')
    expect(root.craftable).toBe(true)

    const level2 = root.children[0]
    // ceil(5 / 2) = 3 parent runs, 2 per run.
    expect(level2.itemId).toBe(200)
    expect(level2.requiredQuantity).toBe(6)
    expect(level2.mode).toBe('AUTO')

    const level3 = level2.children[0]
    // ceil(6 / 3) = 2 runs, 4 per run.
    expect(level3.itemId).toBe(300)
    expect(level3.requiredQuantity).toBe(8)
    expect(level3.mode).toBe('AUTO')

    const level4 = level3.children[0]
    // ceil(8 / 1) = 8 runs, 1 per run.
    expect(level4.itemId).toBe(400)
    expect(level4.name).toBe('Level 4')
    expect(level4.requiredQuantity).toBe(8)
    expect(level4.mode).toBe('BUY')
    expect(level4.craftable).toBe(false)
    expect(level4.children).toEqual([])
  })

  it('lets level-3+ rows be fixed to BUY or CRAFT', () => {
    const model = deepModel()
    const targets: ManualTargetInput[] = [
      { itemId: 100, quantity: 5, lock: 'CRAFT', quality: 'NQ' },
    ]

    const bought = buildManualTree(model, targets, {}, { 300: 'BUY' })
    const level3Bought = bought[0].children[0].children[0]
    expect(level3Bought.mode).toBe('BUY')
    expect(level3Bought.children).toEqual([])

    const crafted = buildManualTree(model, targets, {}, { 300: 'CRAFT' })
    const level3Crafted = crafted[0].children[0].children[0]
    expect(level3Crafted.mode).toBe('CRAFT')
    expect(level3Crafted.children.map((child) => child.itemId)).toEqual([400])

    const auto = buildManualTree(model, targets, {}, { 300: 'AUTO' })
    const level3Auto = auto[0].children[0].children[0]
    expect(level3Auto.mode).toBe('AUTO')
    expect(level3Auto.children.map((child) => child.itemId)).toEqual([400])
  })

  it('shows a raw ingredient as a buy-only leaf with its required quantity', () => {
    const tree = buildManualTree(
      recipeViewModel(),
      [{ ...target, quality: 'NQ', lock: 'CRAFT' }],
      {},
    )

    expect(tree[0].children.map((node) => node.itemId)).toEqual([200, 300])
    expect(tree[0].children[1]).toEqual({
      itemId: 300,
      name: 'Raw A',
      hq: false,
      // 1 per target run × ceil(3 / 1) runs.
      requiredQuantity: 3,
      craftable: false,
      craftUnavailableBecauseHq: false,
      mode: 'BUY',
      children: [],
    })
  })

  it('applies quality overrides to an ingredient without making it craftable', () => {
    const tree = buildManualTree(
      recipeViewModel(),
      [{ ...target, quality: 'NQ', lock: 'CRAFT' }],
      { 300: 'HQ' } as Record<number, Quality>,
    )
    const raw = tree[0].children[1]

    expect(raw.hq).toBe(true)
    expect(raw.craftable).toBe(false)
    expect(raw.craftUnavailableBecauseHq).toBe(false)
    expect(raw.mode).toBe('BUY')
  })

  it('shows an explicit AUTO target without inferring a plan mode', () => {
    const tree = buildManualTree(baseModel(), [target], {})

    expect(tree[0].name).toBe('Target')
    expect(tree[0].mode).toBe('AUTO')
    expect(tree[0].craftable).toBe(true)
    expect(tree[0].requiredQuantity).toBe(3)
    expect(tree[0].children.map((node) => node.itemId)).toEqual([200])

    const child = tree[0].children[0]
    // 2 per target run × ceil(3 / 1) runs.
    expect(child.requiredQuantity).toBe(6)
    expect(child.mode).toBe('AUTO')
    expect(child.children.map((node) => node.itemId)).toEqual([300, 400])
    expect(child.children.map((node) => node.mode)).toEqual(['BUY', 'BUY'])
  })

  it('keeps a bought target childless even with ingredients in its recipe', () => {
    const tree = buildManualTree(
      recipeViewModel(),
      [{ ...target, lock: 'BUY' }],
      {},
    )

    expect(tree[0].mode).toBe('BUY')
    expect(tree[0].children).toEqual([])
  })

  it('uses the target mode for an ingredient that is also a target', () => {
    const tree = buildManualTree(
      baseModel(),
      [
        { ...target, lock: 'CRAFT' },
        { itemId: 200, quantity: 1, lock: 'BUY', quality: 'NQ' },
      ],
      {},
    )

    const nested = tree[0].children[0]
    expect(nested.itemId).toBe(200)
    expect(nested.mode).toBe('BUY')
    expect(nested.children).toEqual([])
    expect(tree[1].mode).toBe('BUY')

    // An AUTO target still wins over a nested manual choice.
    const autoTarget = buildManualTree(
      baseModel(),
      [
        { ...target, lock: 'CRAFT' },
        { itemId: 200, quantity: 1, lock: 'AUTO', quality: 'NQ' },
      ],
      {},
      { 200: 'CRAFT' },
    )
    expect(autoTarget[0].children[0].mode).toBe('AUTO')
  })

  it('reads per-row choices for nested craftable items', () => {
    const targets: ManualTargetInput[] = [{ ...target, lock: 'CRAFT', quality: 'NQ' }]

    const crafted = buildManualTree(baseModel(), targets, {}, { 200: 'CRAFT' })
    expect(crafted[0].children[0].mode).toBe('CRAFT')
    expect(crafted[0].children[0].children.map((node) => node.itemId)).toEqual([300, 400])

    const bought = buildManualTree(baseModel(), targets, {}, { 200: 'BUY' })
    expect(bought[0].children[0].mode).toBe('BUY')
    expect(bought[0].children[0].children).toEqual([])

    const auto = buildManualTree(baseModel(), targets, {}, { 200: 'AUTO' })
    expect(auto[0].children[0].mode).toBe('AUTO')
    expect(auto[0].children[0].children).toHaveLength(2)
  })

  it('coerces CRAFT to BUY for a target with no HQ-capable recipe', () => {
    const tree = buildManualTree(
      baseModel(),
      [{ itemId: 500, quantity: 2, lock: 'CRAFT', quality: 'HQ' }],
      {},
    )
    const node = tree[0]

    expect(node.craftable).toBe(false)
    expect(node.craftUnavailableBecauseHq).toBe(true)
    expect(node.mode).toBe('BUY')
    expect(node.children).toEqual([])
  })

  it('coerces a nested CRAFT choice on a non-craftable SKU to BUY', () => {
    const model = baseModel()
    model.recipes = model.recipes.map((recipe) =>
      recipe.resultItemId === 200 ? { ...recipe, canHq: false } : recipe,
    )
    const tree = buildManualTree(
      model,
      [{ ...target, lock: 'CRAFT' }],
      { 200: 'HQ' } as Record<number, Quality>,
      { 200: 'CRAFT' },
    )
    const child = tree[0].children[0]

    expect(child.hq).toBe(true)
    expect(child.craftable).toBe(false)
    expect(child.craftUnavailableBecauseHq).toBe(true)
    expect(child.mode).toBe('BUY')
    expect(child.children).toEqual([])
  })

  it('stops recursion on recipe cycles using the ancestor stack', () => {
    const model = baseModel()
    model.items = [
      { itemId: 100, name: 'A', canBeHq: true },
      { itemId: 200, name: 'B', canBeHq: true },
    ]
    model.recipes = [
      {
        id: 1,
        resultItemId: 100,
        yield: 1,
        canHq: true,
        ingredients: [{ itemId: 200, amount: 1 }],
      },
      {
        id: 2,
        resultItemId: 200,
        yield: 1,
        canHq: true,
        ingredients: [{ itemId: 100, amount: 1 }],
      },
    ]
    const tree = buildManualTree(
      model,
      [{ itemId: 100, quantity: 1, lock: 'CRAFT', quality: 'NQ' }],
      {},
    )

    const child = tree[0].children[0]
    const cycle = child.children[0]
    expect(child.itemId).toBe(200)
    expect(cycle.itemId).toBe(100)
    expect(cycle.children).toEqual([])
  })
})

describe('collectManualItemIds', () => {
  it('collects every reachable item in the full recipe tree, ignoring modes', () => {
    const model = recipeViewModel()
    const ids = collectManualItemIds(model, [{ ...target, lock: 'BUY', quality: 'NQ' }])

    expect([...ids].sort((left, right) => left - right)).toEqual([100, 200, 300, 400])
  })
})

describe('buildManualLocks', () => {
  it('locks target choices and reachable manual choices, skipping AUTO, stale and raw CRAFT', () => {
    const targets: ManualTargetInput[] = [{ ...target, lock: 'AUTO', quality: 'NQ' }]
    const locks = buildManualLocks(recipeViewModel(), targets, {}, {
      100: 'CRAFT',
      200: 'CRAFT',
      300: 'CRAFT',
      400: 'BUY',
      999: 'BUY',
    })

    expect(locks).toEqual({ 200: 'CRAFT', 400: 'BUY' })
  })

  it('locks manual choices even under a BUY target using the full tree', () => {
    const targets: ManualTargetInput[] = [{ ...target, lock: 'BUY', quality: 'NQ' }]
    const locks = buildManualLocks(recipeViewModel(), targets, {}, { 200: 'CRAFT' })

    expect(locks).toEqual({ 100: 'BUY', 200: 'CRAFT' })
  })

  it('lets explicit target locks win over manual choices and skips impossible target CRAFT', () => {
    const targets: ManualTargetInput[] = [
      { itemId: 100, quantity: 3, lock: 'BUY', quality: 'NQ' },
      { itemId: 500, quantity: 1, lock: 'CRAFT', quality: 'HQ' },
      { itemId: 300, quantity: 1, lock: 'CRAFT', quality: 'NQ' },
    ]
    const locks = buildManualLocks(recipeViewModel(), targets, {}, { 100: 'CRAFT' })

    expect(locks).toEqual({ 100: 'BUY' })
  })

  it('keeps craftable target CRAFT and always locks target BUY', () => {
    const targets: ManualTargetInput[] = [
      { itemId: 100, quantity: 3, lock: 'CRAFT', quality: 'NQ' },
      { itemId: 500, quantity: 1, lock: 'BUY', quality: 'HQ' },
    ]

    expect(buildManualLocks(recipeViewModel(), targets, {})).toEqual({
      100: 'CRAFT',
      500: 'BUY',
    })
  })

  it('skips manual CRAFT when a reachable occurrence is HQ without an HQ-capable recipe', () => {
    const model = recipeViewModel()
    model.recipes = model.recipes.map((recipe) =>
      recipe.resultItemId === 200 ? { ...recipe, canHq: false } : recipe,
    )
    const targets: ManualTargetInput[] = [{ ...target, lock: 'AUTO', quality: 'NQ' }]

    expect(
      buildManualLocks(model, targets, { 200: 'HQ' } as Record<number, Quality>, {
        200: 'CRAFT',
      }),
    ).toEqual({})
    expect(buildManualLocks(model, targets, {}, { 200: 'CRAFT' })).toEqual({
      200: 'CRAFT',
    })
  })

  it('ignores AUTO manual choices and choices outside the current tree', () => {
    const targets: ManualTargetInput[] = [{ ...target, lock: 'AUTO', quality: 'NQ' }]
    const locks = buildManualLocks(recipeViewModel(), targets, {}, {
      200: 'AUTO',
      500: 'CRAFT',
    })

    expect(locks).toEqual({})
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
