import type {
  PlanModelResponse,
  PlanModelWorld,
  PlanOption,
  Quality,
} from '../api/types'
import { findRecipe, type ManualMode } from './manual'
import { marketTaxFor, resolveMarketTaxPercent } from './tax'

export type PriceMode = 'optimal' | 'unit'

export interface PricedLot {
  itemId: number
  worldId: number
  world: string
  quantity: number
  unitPrice: number
  lineTotal: number
  tax: number
  total: number
  vendor: boolean
}

export interface PriceVariant {
  mode: PriceMode
  lots: PricedLot[]
  units: number
  total: number
  average: number
}

export interface SkuBuyPrice {
  needed: number
  optimal: PriceVariant | null
  unit: PriceVariant | null
}

export interface CraftVariant {
  mode: PriceMode
  lots: PricedLot[]
  total: number
  costBasis: number
}

export interface SkuCraftPrice {
  needed: number
  optimal: CraftVariant | null
  unit: CraftVariant | null
}

export interface BuyOptions {
  includeVendors: boolean
  /** ADR 0008: physical DCs reachable from the home world. */
  allowedPhysicalDcs?: ReadonlySet<string>
  /** Route-scoped worlds; market lots outside the set are excluded, vendors stay eligible. */
  allowedWorldIds?: ReadonlySet<number>
}

export interface CraftOptions extends BuyOptions {
  qualityOverrides: Record<number, Quality>
  plan?: PlanOption | null
}

/** Positive whole units to buy; malformed or non-positive input demands one. */
function requiredUnits(quantity: number): number {
  if (!Number.isFinite(quantity)) {
    return 1
  }
  return Math.max(1, Math.ceil(quantity))
}

function usablePrice(price: number): boolean {
  return Number.isFinite(price) && price >= 0
}

/** Buy prices only make sense for EU worlds; a lot with no matching world is dropped. */
function isEuropean(world: PlanModelWorld | undefined): world is PlanModelWorld {
  if (!world) {
    return false
  }
  const physical = typeof world.physicalDc === 'string' ? world.physicalDc.toLowerCase() : ''
  const dc = typeof world.dataCenterId === 'string' ? world.dataCenterId.toLowerCase() : ''
  return physical === 'europe' || dc === 'chaos' || dc === 'light'
}

/** One eligible market listing, already taxed for its whole line. */
interface MarketLot {
  world: PlanModelWorld
  quantity: number
  unitPrice: number
  lineTotal: number
  tax: number
  total: number
  unit: number
}

/** Cheapest NQ NPC vendor price from either source, or null. Vendors are untaxed. */
function cheapestVendorPrice(model: PlanModelResponse, itemId: number): number | null {
  let cheapest: number | null = null
  const consider = (price: number | undefined) => {
    if (typeof price === 'number' && usablePrice(price)) {
      cheapest = cheapest === null ? price : Math.min(cheapest, price)
    }
  }
  consider(model.vendorPrices?.[String(itemId)])
  for (const vendor of model.vendors) {
    if (vendor.itemId === itemId) {
      consider(vendor.price)
    }
  }
  return cheapest
}

function pricedMarket(lot: MarketLot, itemId: number): PricedLot {
  return {
    itemId,
    worldId: lot.world.id,
    world: lot.world.name,
    quantity: lot.quantity,
    unitPrice: lot.unitPrice,
    lineTotal: lot.lineTotal,
    tax: lot.tax,
    total: lot.total,
    vendor: false,
  }
}

function pricedVendor(itemId: number, quantity: number, unitPrice: number): PricedLot {
  const lineTotal = unitPrice * quantity
  return {
    itemId,
    worldId: 0,
    world: 'NPC',
    quantity,
    unitPrice,
    lineTotal,
    tax: 0,
    total: lineTotal,
    vendor: true,
  }
}

function makeVariant(mode: PriceMode, lots: PricedLot[]): PriceVariant {
  let units = 0
  let total = 0
  for (const lot of lots) {
    units += lot.quantity
    total += lot.total
  }
  return { mode, lots, units, total, average: units > 0 ? total / units : 0 }
}

/**
 * Eligible lots for one SKU, ordered by effective unit price (tax included),
 * then whole-line cost, world and size so every strategy is deterministic.
 */
function eligibleLots(
  model: PlanModelResponse,
  itemId: number,
  hq: boolean,
  allowedPhysicalDcs?: ReadonlySet<string>,
  allowedWorldIds?: ReadonlySet<number>,
): MarketLot[] {
  const percent = resolveMarketTaxPercent(model.marketTaxPercent)
  const worlds = new Map(model.worlds.map((world) => [world.id, world]))
  const lots: MarketLot[] = []
  for (const lot of model.lots) {
    if (lot.itemId !== itemId || lot.hq !== hq) {
      continue
    }
    const world = worlds.get(lot.worldId)
    if (!world) {
      continue
    }
    // New servers: only physical DCs reachable from the home world are eligible.
    // Old servers/tests keep the EU-only fallback.
    const eligible = allowedPhysicalDcs
      ? allowedPhysicalDcs.has(world.physicalDc?.toLowerCase() ?? '')
      : isEuropean(world)
    if (!eligible) {
      continue
    }
    if (allowedWorldIds && !allowedWorldIds.has(world.id)) {
      continue
    }
    const quantity = Math.floor(lot.quantity)
    if (!Number.isFinite(quantity) || quantity <= 0 || !usablePrice(lot.pricePerUnit)) {
      continue
    }
    const lineTotal = lot.pricePerUnit * quantity
    if (!Number.isFinite(lineTotal) || lineTotal < 0) {
      continue
    }
    const tax = marketTaxFor(lineTotal, percent)
    const total = lineTotal + tax
    lots.push({
      world,
      quantity,
      unitPrice: lot.pricePerUnit,
      lineTotal,
      tax,
      total,
      unit: total / quantity,
    })
  }
  lots.sort(
    (left, right) =>
      left.unit - right.unit ||
      left.total - right.total ||
      left.world.id - right.world.id ||
      right.quantity - left.quantity,
  )
  return lots
}

/** No-fit order: cheapest whole line, then world, then bigger lot. */
function lineOrder(left: MarketLot, right: MarketLot): number {
  return (
    left.total - right.total ||
    left.world.id - right.world.id ||
    right.quantity - left.quantity
  )
}

/**
 * Greedy unit-price strategy: cheapest fitting lot first; if none fits, cheapest
 * whole line (or the vendor when it undercuts it). This avoids overbuying
 * whenever an exact fit exists, unlike the optimal strategy.
 */
function unitVariant(
  itemId: number,
  needed: number,
  lots: MarketLot[],
  vendor: number | null,
): PriceVariant | null {
  const used = new Set<number>()
  const chosen: PricedLot[] = []
  let remaining = needed

  while (remaining > 0) {
    let fit = -1
    for (let index = 0; index < lots.length; index += 1) {
      if (!used.has(index) && lots[index].quantity <= remaining) {
        fit = index
        break
      }
    }

    if (fit >= 0) {
      if (vendor !== null && vendor < lots[fit].unit) {
        chosen.push(pricedVendor(itemId, remaining, vendor))
        remaining = 0
        break
      }
      used.add(fit)
      chosen.push(pricedMarket(lots[fit], itemId))
      remaining -= lots[fit].quantity
      continue
    }

    let next = -1
    for (let index = 0; index < lots.length; index += 1) {
      if (used.has(index)) {
        continue
      }
      if (next < 0 || lineOrder(lots[index], lots[next]) < 0) {
        next = index
      }
    }
    if (next < 0) {
      if (vendor === null) {
        return null
      }
      chosen.push(pricedVendor(itemId, remaining, vendor))
      remaining = 0
      break
    }
    if (vendor !== null && vendor * remaining < lots[next].total) {
      chosen.push(pricedVendor(itemId, remaining, vendor))
      remaining = 0
      break
    }
    used.add(next)
    chosen.push(pricedMarket(lots[next], itemId))
    remaining = Math.max(0, remaining - lots[next].quantity)
  }

  return makeVariant('unit', chosen)
}

interface KnapsackState {
  total: number
  units: number
  lines: number
  take: number[]
}

/** Lexicographic tie-break: lower total, less overbuy, fewer lines. */
function better(left: KnapsackState, right: KnapsackState): boolean {
  if (left.total !== right.total) {
    return left.total < right.total
  }
  if (left.units !== right.units) {
    return left.units < right.units
  }
  return left.lines < right.lines
}

/**
 * Exact 0/1 knapsack over whole lots (covered units capped at `needed`), then
 * every reachable state may finish its shortfall at the vendor unit price.
 */
function optimalVariant(
  itemId: number,
  needed: number,
  lots: MarketLot[],
  vendor: number | null,
): PriceVariant | null {
  let states: Array<KnapsackState | null> = new Array(needed + 1).fill(null)
  states[0] = { total: 0, units: 0, lines: 0, take: [] }

  for (let index = 0; index < lots.length; index += 1) {
    const lot = lots[index]
    const next = states.slice()
    for (let covered = 0; covered <= needed; covered += 1) {
      const state = states[covered]
      if (!state) {
        continue
      }
      const coveredAfter = Math.min(needed, covered + lot.quantity)
      const candidate: KnapsackState = {
        total: state.total + lot.total,
        units: state.units + lot.quantity,
        lines: state.lines + 1,
        take: [...state.take, index],
      }
      const current = next[coveredAfter]
      if (!current || better(candidate, current)) {
        next[coveredAfter] = candidate
      }
    }
    states = next
  }

  let best: KnapsackState | null = null
  let bestGap = 0
  for (let covered = 0; covered <= needed; covered += 1) {
    const state = states[covered]
    if (!state) {
      continue
    }
    const gap = needed - covered
    if (gap > 0 && vendor === null) {
      continue
    }
    const candidate: KnapsackState = {
      total: state.total + (vendor === null ? 0 : vendor * gap),
      units: state.units + gap,
      lines: state.lines + (gap > 0 ? 1 : 0),
      take: state.take,
    }
    if (!best || better(candidate, best)) {
      best = candidate
      bestGap = gap
    }
  }

  if (!best) {
    return null
  }
  const chosen = best.take.map((index) => pricedMarket(lots[index], itemId))
  if (bestGap > 0 && vendor !== null) {
    chosen.push(pricedVendor(itemId, bestGap, vendor))
  }
  return makeVariant('optimal', chosen)
}

export function priceBuy(
  model: PlanModelResponse,
  itemId: number,
  hq: boolean,
  quantity: number,
  options: BuyOptions,
): SkuBuyPrice {
  const needed = requiredUnits(quantity)
  const lots = eligibleLots(
    model,
    itemId,
    hq,
    options.allowedPhysicalDcs,
    options.allowedWorldIds,
  )
  const vendor =
    options.includeVendors && !hq ? cheapestVendorPrice(model, itemId) : null
  return {
    needed,
    optimal: optimalVariant(itemId, needed, lots, vendor),
    unit: unitVariant(itemId, needed, lots, vendor),
  }
}

export function priceCraft(
  model: PlanModelResponse,
  itemId: number,
  hq: boolean,
  quantity: number,
  options: CraftOptions,
): SkuCraftPrice {
  const needed = requiredUnits(quantity)
  const recipe = findRecipe(model, itemId, hq, options.plan ?? undefined)
  if (!recipe) {
    return { needed, optimal: null, unit: null }
  }
  const runs = Math.max(1, Math.ceil(needed / Math.max(1, recipe.yield)))

  const craft = (mode: PriceMode): CraftVariant | null => {
    const lots: PricedLot[] = []
    let total = 0
    let costBasis = 0
    for (const ingredient of recipe.ingredients) {
      const ingredientNeeded = ingredient.amount * runs
      const ingredientHq = options.qualityOverrides[ingredient.itemId] === 'HQ'
      const buy = priceBuy(model, ingredient.itemId, ingredientHq, ingredientNeeded, {
        includeVendors: options.includeVendors,
        allowedPhysicalDcs: options.allowedPhysicalDcs,
      })
      const variant = buy[mode]
      if (!variant) {
        return null
      }
      lots.push(...variant.lots)
      total += variant.total
      costBasis += ingredientNeeded * variant.average
    }
    return { mode, lots, total, costBasis }
  }

  return { needed, optimal: craft('optimal'), unit: craft('unit') }
}

/** A direct ingredient of a crafted parent, already priced in both variants. */
export interface CraftChildPrice {
  mode: ManualMode
  requiredQuantity: number
  buy: SkuBuyPrice
  craft: SkuCraftPrice | null
}

/**
 * Aggregates a crafted parent's direct ingredients using each child's selected
 * mode. CRAFT children contribute their one-level craft variant; BUY children
 * contribute their buy variant. Any missing chosen variant yields null.
 */
export function combineCraftVariant(
  mode: PriceMode,
  children: readonly CraftChildPrice[],
): CraftVariant | null {
  const lots: PricedLot[] = []
  let total = 0
  let costBasis = 0
  for (const child of children) {
    if (child.mode === 'CRAFT') {
      const variant = child.craft?.[mode]
      if (!variant) {
        return null
      }
      lots.push(...variant.lots)
      total += variant.total
      costBasis += variant.costBasis
    } else {
      const variant = child.buy[mode]
      if (!variant) {
        return null
      }
      lots.push(...variant.lots)
      total += variant.total
      costBasis += child.requiredQuantity * variant.average
    }
  }
  return { mode, lots, total, costBasis }
}
