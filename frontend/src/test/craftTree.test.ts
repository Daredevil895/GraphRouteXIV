import { describe, expect, it } from 'vitest'

import type { CraftStep } from '../api/types'
import { indexCrafts, pickCraft } from '../lib/craft'

function craft(recipeId: number, hq: boolean): CraftStep {
  return {
    itemId: 5371,
    itemName: 'Walnut Lumber',
    recipeId,
    hq,
    runs: 1,
    yield: 1,
    produced: 1,
    ingredients: [],
  }
}

describe('craft tree SKU selection', () => {
  it('prefers the craft with exactly the requested quality', () => {
    const index = indexCrafts([craft(1, false), craft(2, true)])

    expect(pickCraft(index, 5371, false)?.recipeId).toBe(1)
    expect(pickCraft(index, 5371, true)?.recipeId).toBe(2)
  })

  it('falls back by itemId only when the item has a single craft', () => {
    const index = indexCrafts([craft(2, true)])

    // The only craft for the item is still better than hiding the node.
    expect(pickCraft(index, 5371, false)?.recipeId).toBe(2)
  })

  it('does not pick between multiple crafts of another quality', () => {
    const index = indexCrafts([craft(1, true), craft(2, true)])

    expect(pickCraft(index, 5371, false)).toBeUndefined()
    expect(pickCraft(index, 9999, false)).toBeUndefined()
  })
})
