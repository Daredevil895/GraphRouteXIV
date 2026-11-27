import type { CraftStep } from '../api/types'
import { skuKey } from '../solver/model'

export interface CraftIndex {
  bySku: Map<number, CraftStep>
  byItem: Map<number, CraftStep[]>
}

export function indexCrafts(crafts: CraftStep[]): CraftIndex {
  const bySku = new Map<number, CraftStep>()
  const byItem = new Map<number, CraftStep[]>()
  for (const craft of crafts) {
    bySku.set(skuKey(craft.itemId, craft.hq), craft)
    const list = byItem.get(craft.itemId)
    if (list) {
      list.push(craft)
    } else {
      byItem.set(craft.itemId, [craft])
    }
  }
  return { bySku, byItem }
}

/**
 * Picks the craft for exactly this SKU. A craft of another quality is never
 * substituted; the item-level fallback is only safe when the plan contains a
 * single craft for that item (there is nothing else to confuse it with).
 */
export function pickCraft(
  index: CraftIndex,
  itemId: number,
  hq: boolean,
): CraftStep | undefined {
  const exact = index.bySku.get(skuKey(itemId, hq))
  if (exact) {
    return exact
  }
  const crafts = index.byItem.get(itemId)
  return crafts?.length === 1 ? crafts[0] : undefined
}
