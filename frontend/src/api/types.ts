export interface World {
  id: number
  name: string
}

export interface DataCenter {
  id: string
  name: string
  physicalDc: string
  region: string
  worlds: World[]
}

export interface MetaLimits {
  maxTargets: number
  maxRecipeItems: number
  maxMoves: number
  /** Added in round 3; older servers omit it. */
  maxLotsPerSku?: number
  /** Added in round 3; older servers omit it. */
  maxRunsPerRecipe?: number
  /** Added in round 3; older servers omit it. */
  maxVendorQuantity?: number
}

/**
 * Route-cost coefficients from `/meta` (round 3). `route = euWorld * m +
 * materiaWorld * k + euBase * anyEu + materiaBase * anyMat - bothDiscount * both`.
 */
export interface RouteCost {
  euWorld: number
  materiaWorld: number
  euBase: number
  materiaBase: number
  bothDiscount: number
}

export type TravelReachability = 'same' | 'open' | 'temporary' | 'blocked'

export interface TravelPhysicalDataCenter {
  id: string
  name: string
  logicalDataCenters: string[]
}

/** ADR 0008 travel costs. `base[homePhysical][destinationPhysical]` is null when blocked. */
export interface TravelCosts {
  world: number
  base: Record<string, Record<string, number | null>>
  multiPhysicalDiscount: number
}

export interface TravelInfo {
  revision: string
  physicalDataCenters: TravelPhysicalDataCenter[]
  reachability: Record<string, Record<string, TravelReachability>>
  costs: TravelCosts
}

export interface MetaResponse {
  patch: string | null
  importedAt: string | null
  limits?: MetaLimits
  /** Legacy round-3 coefficients; newer servers send `travel` instead. */
  routeCost?: RouteCost
  /** ADR 0008 physical-DC travel matrix; older servers omit it. */
  travel?: TravelInfo
  /** Market-lot tax percentage (5 on current servers); older servers omit it. */
  marketTaxPercent?: number
  dataCenters: DataCenter[]
}

export interface ItemSummary {
  id: number
  name: string
  /** Nullable in the API DTO (`Integer`); icon URLs are also null when it is missing. */
  iconId: number | null
  iconUrl: string | null
  marketable: boolean
  canBeHq: boolean
}

/** One recipe as returned by `GET /api/v1/items/{id}` (spec §3.3). */
export interface ItemRecipeIngredient {
  itemId: number
  name: string
  amount: number
}

export interface ItemRecipe {
  id: number
  craftType: string | null
  jobLevel: number | null
  stars: number
  yield: number
  canHq: boolean
  expert: boolean
  specializationRequired: boolean
  requiredBookId: number | null
  requiredBook: string | null
  requiredStatus: number | null
  requiredItem: number | null
  ingredients: ItemRecipeIngredient[]
}

export interface ItemDetails {
  id: number
  name: string
  iconId: number | null
  iconUrl: string | null
  marketable: boolean
  canBeHq: boolean
  untradable: boolean
  recipes: ItemRecipe[]
}

export type LockMode = 'BUY' | 'CRAFT'
export type Quality = 'NQ' | 'HQ'
export type CraftStrategy = 'AUTO' | 'TARGET_ONLY' | 'FULL_TREE'

export interface TargetRequest {
  itemId: number
  quantity: number
  quality?: Quality
}

export interface PlanRequest {
  homeWorldId: number
  targets: TargetRequest[]
  maxMoves: number
  includeVendors: boolean
  /**
   * JSON object keys are always strings — the contract fixes `Record<string, LockMode>`
   * (the server parses them into `Map<Integer,String>`).
   */
  locks?: Record<string, LockMode>
  refresh?: boolean
  craftStrategy?: CraftStrategy
  allowCraftFallback?: boolean
  qualityOverrides?: Record<number, Quality>
}

export interface VendorInfo {
  npcId: number
  npcName: string | null
  npcTitle: string | null
  zoneId: number
  zone: string | null
  mapId: number | null
  x: number | null
  y: number | null
}

/** Reasons fixed by contract v2; older servers may still send an unknown string. */
export type UnavailableReason =
  | 'NO_MARKET_OR_VENDOR'
  | 'NO_HQ_LISTINGS'
  | 'NOT_TRADEABLE'
  | (string & {})

export interface UnavailableItem {
  itemId: number
  name: string
  reason: UnavailableReason
  hq: boolean
}

export interface Purchase {
  worldId: number
  world: string
  itemId: number
  itemName: string
  quantity: number
  unitPrice: number
  /** `unitPrice * quantity`, before market tax. */
  lineTotal: number
  /** Market tax for this line; always 0 for NPC vendor purchases. */
  tax: number
  /** `lineTotal + tax`; the amount actually paid. */
  totalWithTax: number
  hq: boolean
  vendor: VendorInfo | null
}

export interface CraftIngredient {
  itemId: number
  itemName: string
  amount: number
}

export interface CraftStep {
  itemId: number
  itemName: string
  recipeId: number
  hq: boolean
  runs: number
  yield: number
  produced: number
  ingredients: CraftIngredient[]
}

export interface Leftover {
  itemId: number
  itemName: string
  quantity: number
  hq: boolean
}

export interface PlanOption {
  moves: number
  totalCost: number
  purchases: Purchase[]
  crafts: CraftStep[]
  leftovers: Leftover[]
  worlds: string[]
  /** Present in contract v2; false/absent means the solver hit its time limit. */
  provenOptimal?: boolean
}

// Response of POST /api/v1/plans/model — the MILP input for the client solver.

export interface PlanModelWorld {
  id: number
  name: string
  dataCenterId: string
  physicalDc: string
  region: string
}

export interface PlanModelItem {
  itemId: number
  name: string
  canBeHq: boolean
  /** Round 5: present on new backends; relative path served from `data/icons`. */
  iconId?: number | null
  iconUrl?: string | null
}

export interface PlanModelDemand {
  itemId: number
  name: string
  hq: boolean
  quantity: number
}

export interface PlanModelIngredient {
  itemId: number
  amount: number
}

export interface PlanModelRecipe {
  id: number
  resultItemId: number
  yield: number
  /**
   * Effective HQ capability (`recipe.can_hq && item.can_be_hq`) from contract v2.
   * Older servers omit it; a missing value is treated as `true`.
   */
  canHq?: boolean
  ingredients: PlanModelIngredient[]
}

export interface PlanModelLot {
  itemId: number
  worldId: number
  hq: boolean
  pricePerUnit: number
  quantity: number
  total: number
}

export interface PlanModelVendor {
  itemId: number
  price: number
  vendor: VendorInfo | null
}

export interface PlanModelResponse {
  pricesAsOf: string
  /** Travel-matrix revision the model was built against (ADR 0008); older servers omit it. */
  travelRevision?: string
  /** Newest `lastUploadTime` among the requested items (round 3, nullable). */
  marketDataAsOf?: string | null
  craftStrategy?: CraftStrategy
  /** Market-lot tax percentage (5 on current servers); older servers omit it. */
  marketTaxPercent?: number
  homeWorldId: number
  maxMoves: number
  worlds: PlanModelWorld[]
  items: PlanModelItem[]
  demands: PlanModelDemand[]
  qualityOverrides?: Record<string, Quality>
  recipes: PlanModelRecipe[]
  lots: PlanModelLot[]
  vendors: PlanModelVendor[]
  /**
   * Round 3: `itemId -> cheapest NQ vendor price`. String keys are JSON object
   * keys. When absent, the client collapses `vendors` to the minimum itself.
   */
  vendorPrices?: Record<string, number> | null
  warnings: string[]
}
