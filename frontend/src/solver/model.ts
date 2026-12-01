import type {
  PlanModelLot,
  PlanModelRecipe,
  PlanModelResponse,
  PlanModelWorld,
  TravelInfo,
  VendorInfo,
} from '../api/types'
import { marketTaxFor, resolveMarketTaxPercent } from '../lib/tax'
import { DEFAULT_LIMITS, type SolverLimits } from './limits'

/**
 * HiGHS treats this as +infinity in row/column bounds.
 * Kept local so the main bundle never imports the WASM package.
 */
export const HIGHS_INF = 1e30

export interface RawModelLike {
  numCol: number
  numRow: number
  sense: 'minimize'
  colCost: Float64Array
  colLower: Float64Array
  colUpper: Float64Array
  rowLower: Float64Array
  rowUpper: Float64Array
  matrix: {
    start: Int32Array
    index: Int32Array
    value: Float64Array
  }
  integrality: Int32Array
}

export interface MipSku {
  key: number
  itemId: number
  hq: boolean
}

export interface MipLotRef {
  column: number
  lot: PlanModelLot
}

export interface MipVendorRef {
  column: number
  itemId: number
  price: number
  vendor: VendorInfo | null
}

export interface MipRecipeRef {
  column: number
  recipe: PlanModelRecipe
  hq: boolean
}

export interface MipWorldRef {
  column: number
  worldId: number
  /** Physical data center id from the ADR 0008 travel matrix. */
  physical: string
}

export interface MipPhysicalRef {
  column: number
  physical: string
}

export interface BuiltMip {
  raw: RawModelLike
  routeRow: number
  travel: TravelInfo
  homePhysical: string
  /** World id -> physical data center id. */
  worldPhysical: Map<number, string>
  physicals: MipPhysicalRef[]
  /** Market-lot tax percentage used for the lot column costs (0..5). */
  marketTaxPercent: number
  lots: MipLotRef[]
  vendors: MipVendorRef[]
  recipes: MipRecipeRef[]
  worlds: MipWorldRef[]
  skus: MipSku[]
  itemNames: Map<number, string>
  demand: Map<number, number>
  ingredientQuality: Map<number, boolean>
  worldNames: Map<number, string>
  worldDataCenters: Map<number, string>
  homeWorldId: number
}

interface Row {
  lower: number
  upper: number
  entries: Map<number, number>
}

/** Maps logical DCs and worlds to their physical data center (ADR 0008). */
function makePhysicalResolver(travel: TravelInfo) {
  const logical = new Map<string, string>()
  const physicalIds = new Map<string, string>()
  for (const physical of travel.physicalDataCenters) {
    physicalIds.set(physical.id.toLowerCase(), physical.id)
    for (const logicalDc of physical.logicalDataCenters) {
      logical.set(logicalDc.toLowerCase(), physical.id)
    }
  }
  const fallback = (dataCenterId: string): string =>
    dataCenterId.toLowerCase() === 'materia' ? 'oceania' : 'europe'

  return {
    ofWorld(world: PlanModelWorld): string {
      const byDc = logical.get(world.dataCenterId?.toLowerCase() ?? '')
      if (byDc) {
        return byDc
      }
      const byPhysical = physicalIds.get(world.physicalDc?.toLowerCase() ?? '')
      if (byPhysical) {
        return byPhysical
      }
      return fallback(world.dataCenterId ?? '')
    },
    ofDc(dataCenterId: string | undefined): string {
      const byDc = logical.get(dataCenterId?.toLowerCase() ?? '')
      return byDc ?? fallback(dataCenterId ?? '')
    },
  }
}

/** Stable key for one item quality (NQ/HQ) pair — the unit of the server balance model. */
export function skuKey(itemId: number, hq: boolean): number {
  return itemId * 2 + (hq ? 1 : 0)
}

export function skuFromKey(key: number): MipSku {
  return { key, itemId: Math.floor(key / 2), hq: key % 2 === 1 }
}

/**
 * Defensive cap mirroring the server's `LotFilter`: keep the cheapest lot per
 * world first, then fill the rest with the cheapest lots. The server already
 * trims to 60 per SKU, so this only matters for old/foreign models.
 */
function capLots(lots: PlanModelLot[], maxPerSku: number): PlanModelLot[] {
  const bySku = new Map<number, PlanModelLot[]>()
  for (const lot of lots) {
    const key = skuKey(lot.itemId, lot.hq)
    const group = bySku.get(key)
    if (group) {
      group.push(lot)
    } else {
      bySku.set(key, [lot])
    }
  }

  const result: PlanModelLot[] = []
  for (const group of bySku.values()) {
    if (group.length <= maxPerSku) {
      result.push(...group)
      continue
    }

    const byWorld = new Map<number, PlanModelLot[]>()
    for (const lot of group) {
      const worldLots = byWorld.get(lot.worldId)
      if (worldLots) {
        worldLots.push(lot)
      } else {
        byWorld.set(lot.worldId, [lot])
      }
    }

    const cheapestFirst = (left: PlanModelLot, right: PlanModelLot) =>
      left.pricePerUnit - right.pricePerUnit || left.quantity - right.quantity

    const chosen: PlanModelLot[] = []
    const seen = new Set<PlanModelLot>()
    for (const worldLots of byWorld.values()) {
      if (chosen.length >= maxPerSku) {
        break
      }
      const cheapest = [...worldLots].sort(cheapestFirst)[0]
      if (cheapest && !seen.has(cheapest)) {
        chosen.push(cheapest)
        seen.add(cheapest)
      }
    }
    const rest = [...group].sort(cheapestFirst)
    for (const lot of rest) {
      if (chosen.length >= maxPerSku) {
        break
      }
      if (!seen.has(lot)) {
        chosen.push(lot)
        seen.add(lot)
      }
    }
    result.push(...chosen)
  }

  return result
}

interface VendorOffer {
  price: number
  vendor: VendorInfo | null
}

/** Parse the round-3 `vendorPrices` map, ignoring invalid entries. */
function parseVendorPrices(
  vendorPrices: Record<string, number> | null | undefined,
): Map<number, number> {
  const parsed = new Map<number, number>()
  for (const [key, value] of Object.entries(vendorPrices ?? {})) {
    const itemId = Number(key)
    if (
      Number.isFinite(itemId) &&
      typeof value === 'number' &&
      Number.isFinite(value) &&
      value >= 0
    ) {
      parsed.set(itemId, value)
    }
  }
  return parsed
}

/**
 * Round 3 sends `vendorPrices` (itemId -> cheapest NQ price); older servers
 * only send the per-zone `vendors` list that has to be collapsed by hand.
 */
function resolveVendorOffers(
  model: PlanModelResponse,
  activeItems: Set<number>,
): Map<number, VendorOffer> {
  const cheapestVendor = new Map<number, VendorOffer>()
  for (const vendor of model.vendors) {
    if (!activeItems.has(vendor.itemId)) {
      continue
    }
    const current = cheapestVendor.get(vendor.itemId)
    if (!current || vendor.price < current.price) {
      cheapestVendor.set(vendor.itemId, { price: vendor.price, vendor: vendor.vendor })
    }
  }

  const prices = parseVendorPrices(model.vendorPrices)
  if (prices.size === 0) {
    return cheapestVendor
  }

  const offers = new Map<number, VendorOffer>()
  for (const itemId of activeItems) {
    const price = prices.get(itemId)
    if (price === undefined) {
      const fallback = cheapestVendor.get(itemId)
      if (fallback) {
        offers.set(itemId, fallback)
      }
      continue
    }
    const location = cheapestVendor.get(itemId)
    offers.set(itemId, {
      price,
      // Prefer the vendor whose listed price matches the map so the purchase
      // shows the right NPC/zone; otherwise keep the cheapest known location.
      vendor:
        location && location.price === price ? location.vendor : (location?.vendor ?? null),
    })
  }
  return offers
}

export function buildMip(
  model: PlanModelResponse,
  maxMoves: number,
  limits: SolverLimits = DEFAULT_LIMITS,
): BuiltMip {
  const homeWorldId = model.homeWorldId
  const travel = limits.travel
  const resolvePhysical = makePhysicalResolver(travel)
  const marketTaxPercent = resolveMarketTaxPercent(model.marketTaxPercent)
  const itemNames = new Map(model.items.map((item) => [item.itemId, item.name]))
  const worldNames = new Map(model.worlds.map((world) => [world.id, world.name]))
  const worldDataCenters = new Map(model.worlds.map((world) => [world.id, world.dataCenterId]))
  const worldPhysical = new Map(
    model.worlds.map((world) => [world.id, resolvePhysical.ofWorld(world)]),
  )
  const homeWorld = model.worlds.find((world) => world.id === homeWorldId)
  const homePhysical = homeWorld ? resolvePhysical.ofWorld(homeWorld) : 'europe'

  // Only items that participate in demand, production or consumption need
  // balance rows. This also prunes deep TARGET_ONLY models where the server
  // still returns lots for the full recipe tree.
  const activeItems = new Set<number>()
  for (const demand of model.demands) {
    activeItems.add(demand.itemId)
  }
  for (const recipe of model.recipes) {
    activeItems.add(recipe.resultItemId)
    for (const ingredient of recipe.ingredients) {
      activeItems.add(ingredient.itemId)
    }
  }
  const itemIds = [...activeItems].sort((left, right) => left - right)
  for (const itemId of itemIds) {
    if (!itemNames.has(itemId)) {
      itemNames.set(itemId, `Item #${itemId}`)
    }
  }

  const demand = new Map<number, number>()
  for (const entry of model.demands) {
    const key = skuKey(entry.itemId, entry.hq)
    demand.set(key, (demand.get(key) ?? 0) + entry.quantity)
  }

  const ingredientQuality = new Map<number, boolean>()
  for (const [itemId, quality] of Object.entries(model.qualityOverrides ?? {})) {
    const parsed = Number(itemId)
    if (Number.isFinite(parsed)) {
      ingredientQuality.set(parsed, quality === 'HQ')
    }
  }

  const lots = capLots(
    model.lots.filter((lot) => activeItems.has(lot.itemId)),
    limits.maxLotsPerSku,
  )

  // Either the round-3 `vendorPrices` map or the per-zone list collapsed to
  // the cheapest offer per item. One vendor column per item in both cases.
  const vendorOffers = resolveVendorOffers(model, activeItems)

  // Columns: x(lots), v(vendors), uNq/uHq(recipes), y(worlds), z(physical DCs).
  const lotRefs: MipLotRef[] = lots.map((lot, index) => ({ column: index, lot }))
  let nextColumn = lotRefs.length

  const vendorRefs: MipVendorRef[] = []
  for (const itemId of [...vendorOffers.keys()].sort((left, right) => left - right)) {
    const offer = vendorOffers.get(itemId)
    if (!offer) {
      continue
    }
    vendorRefs.push({ column: nextColumn, itemId, price: offer.price, vendor: offer.vendor })
    nextColumn += 1
  }

  const recipeRefs: MipRecipeRef[] = []
  for (const recipe of model.recipes) {
    // Contract v2 sends the effective flag; older servers omit it (assume HQ possible).
    const canHq = recipe.canHq !== false
    for (const hq of canHq ? [false, true] : [false]) {
      recipeRefs.push({ column: nextColumn, recipe, hq })
      nextColumn += 1
    }
  }

  const lotWorldIds = new Set<number>()
  for (const lot of lots) {
    if (lot.worldId !== homeWorldId) {
      lotWorldIds.add(lot.worldId)
    }
  }

  const worldRefs: MipWorldRef[] = []
  const worldColumn = new Map<number, number>()
  const addWorld = (worldId: number) => {
    if (worldColumn.has(worldId)) {
      return
    }
    let physical = worldPhysical.get(worldId)
    if (!physical) {
      physical = resolvePhysical.ofDc(worldDataCenters.get(worldId))
      worldPhysical.set(worldId, physical)
    }
    const column = nextColumn
    nextColumn += 1
    worldColumn.set(worldId, column)
    worldRefs.push({ column, worldId, physical })
  }

  for (const world of model.worlds) {
    if (world.id === homeWorldId || !lotWorldIds.has(world.id)) {
      continue
    }
    addWorld(world.id)
  }
  for (const worldId of lotWorldIds) {
    if (!worldColumn.has(worldId)) {
      addWorld(worldId)
    }
  }

  // One binary z_p per physical DC that has a non-home visited world.
  const physicalGroups = new Map<string, MipWorldRef[]>()
  for (const world of worldRefs) {
    const group = physicalGroups.get(world.physical)
    if (group) {
      group.push(world)
    } else {
      physicalGroups.set(world.physical, [world])
    }
  }
  const physicalRefs: MipPhysicalRef[] = []
  const physicalColumn = new Map<string, number>()
  for (const physical of physicalGroups.keys()) {
    const column = nextColumn
    nextColumn += 1
    physicalColumn.set(physical, column)
    physicalRefs.push({ column, physical })
  }
  const numCol = nextColumn

  const colCost = new Float64Array(numCol)
  const colLower = new Float64Array(numCol)
  const colUpper = new Float64Array(numCol)
  const integrality = new Int32Array(numCol)

  for (const ref of lotRefs) {
    // The optimizer must choose lots with the market tax already included.
    const lineTotal = ref.lot.pricePerUnit * ref.lot.quantity
    colCost[ref.column] = lineTotal + marketTaxFor(lineTotal, marketTaxPercent)
    colLower[ref.column] = 0
    colUpper[ref.column] = 1
    integrality[ref.column] = 1
  }
  for (const ref of vendorRefs) {
    colCost[ref.column] = ref.price
    colLower[ref.column] = 0
    colUpper[ref.column] = limits.maxVendorQuantity
    integrality[ref.column] = 1
  }
  for (const ref of recipeRefs) {
    colCost[ref.column] = 0
    colLower[ref.column] = 0
    colUpper[ref.column] = limits.maxRunsPerRecipe
    integrality[ref.column] = 1
  }
  for (const ref of worldRefs) {
    colCost[ref.column] = 0
    colLower[ref.column] = 0
    colUpper[ref.column] = 1
    integrality[ref.column] = 1
  }
  for (const ref of physicalRefs) {
    colCost[ref.column] = 0
    colLower[ref.column] = 0
    colUpper[ref.column] = 1
    integrality[ref.column] = 1
  }

  const rows: Row[] = []
  const balanceRow = new Map<number, Row>()
  const skus: MipSku[] = []
  for (const itemId of itemIds) {
    for (const hq of [false, true]) {
      const key = skuKey(itemId, hq)
      const row: Row = {
        lower: demand.get(key) ?? 0,
        upper: HIGHS_INF,
        entries: new Map(),
      }
      balanceRow.set(key, row)
      rows.push(row)
      skus.push({ key, itemId, hq })
    }
  }

  // Supply >= consumption + demand, per item/quality SKU.
  for (const ref of recipeRefs) {
    const resultRow = balanceRow.get(skuKey(ref.recipe.resultItemId, ref.hq))
    if (resultRow) {
      resultRow.entries.set(
        ref.column,
        (resultRow.entries.get(ref.column) ?? 0) + ref.recipe.yield,
      )
    }
    for (const ingredient of ref.recipe.ingredients) {
      // Ingredient quality comes from qualityOverrides and is independent of
      // whether the recipe run produces NQ or HQ. Both run variables consume it.
      const quality = ingredientQuality.get(ingredient.itemId) ?? false
      const ingredientRow = balanceRow.get(skuKey(ingredient.itemId, quality))
      if (ingredientRow) {
        ingredientRow.entries.set(
          ref.column,
          (ingredientRow.entries.get(ref.column) ?? 0) - ingredient.amount,
        )
      }
    }
  }
  for (const ref of lotRefs) {
    const row = balanceRow.get(skuKey(ref.lot.itemId, ref.lot.hq))
    if (row) {
      row.entries.set(ref.column, (row.entries.get(ref.column) ?? 0) + ref.lot.quantity)
    }
  }
  for (const ref of vendorRefs) {
    // NPC vendors only sell NQ.
    const row = balanceRow.get(skuKey(ref.itemId, false))
    if (row) {
      row.entries.set(ref.column, (row.entries.get(ref.column) ?? 0) + 1)
    }
  }

  // A non-home lot can only be taken if its world is marked as visited.
  for (const ref of lotRefs) {
    if (ref.lot.worldId === homeWorldId) {
      continue
    }
    const yColumn = worldColumn.get(ref.lot.worldId)
    if (yColumn === undefined) {
      continue
    }
    rows.push({
      lower: -HIGHS_INF,
      upper: 0,
      entries: new Map([
        [ref.column, 1],
        [yColumn, -1],
      ]),
    })
  }

  // y_w <= z_p and z_p <= sum(y_w for p): z_p is 1 iff physical p is visited.
  for (const [physical, worlds] of physicalGroups) {
    const zColumn = physicalColumn.get(physical)
    if (zColumn === undefined) {
      continue
    }
    for (const world of worlds) {
      rows.push({
        lower: -HIGHS_INF,
        upper: 0,
        entries: new Map([
          [world.column, 1],
          [zColumn, -1],
        ]),
      })
    }
    const entries = new Map<number, number>([[zColumn, 1]])
    for (const world of worlds) {
      entries.set(world.column, -1)
    }
    rows.push({ lower: -HIGHS_INF, upper: 0, entries })
  }

  // route = sum(world * y_w) + sum(base[home][p] * z_p) <= K
  const routeRow = rows.length
  {
    const entries = new Map<number, number>()
    for (const world of worldRefs) {
      entries.set(world.column, travel.costs.world)
    }
    for (const ref of physicalRefs) {
      const base = travel.costs.base[homePhysical]?.[ref.physical]
      if (typeof base !== 'number') {
        throw new Error(`No travel base cost from ${homePhysical} to ${ref.physical}`)
      }
      entries.set(ref.column, base)
    }
    rows.push({ lower: -HIGHS_INF, upper: maxMoves, entries })
  }

  const rowLower = new Float64Array(rows.length)
  const rowUpper = new Float64Array(rows.length)
  const start = new Int32Array(rows.length + 1)
  const indices: number[] = []
  const values: number[] = []

  for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
    const row = rows[rowIndex]
    rowLower[rowIndex] = row.lower
    rowUpper[rowIndex] = row.upper
    start[rowIndex] = indices.length
    for (const [column, value] of row.entries) {
      if (value !== 0) {
        indices.push(column)
        values.push(value)
      }
    }
  }
  start[rows.length] = indices.length

  return {
    raw: {
      numCol,
      numRow: rows.length,
      sense: 'minimize',
      colCost,
      colLower,
      colUpper,
      rowLower,
      rowUpper,
      matrix: {
        start,
        index: Int32Array.from(indices),
        value: Float64Array.from(values),
      },
      integrality,
    },
    routeRow,
    travel,
    homePhysical,
    worldPhysical,
    physicals: physicalRefs,
    marketTaxPercent,
    lots: lotRefs,
    vendors: vendorRefs,
    recipes: recipeRefs,
    worlds: worldRefs,
    skus,
    itemNames,
    demand,
    ingredientQuality,
    worldNames,
    worldDataCenters,
    homeWorldId,
  }
}
