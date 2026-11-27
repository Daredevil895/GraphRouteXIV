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
}

export interface MetaResponse {
  patch: string | null
  importedAt: string | null
  limits?: MetaLimits
  dataCenters: DataCenter[]
}

export interface ItemSummary {
  id: number
  name: string
  iconId: number
  iconUrl: string
  marketable: boolean
  canBeHq: boolean
}

export interface ItemDetails {
  id: number
  name: string
  iconUrl: string
  marketable: boolean
  canBeHq: boolean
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

export interface UnavailableItem {
  itemId: number
  name: string
  reason: string
  hq: boolean
}

export interface Purchase {
  worldId: number
  world: string
  itemId: number
  itemName: string
  quantity: number
  unitPrice: number
  lineTotal: number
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
}

export interface PlanResponse {
  pricesAsOf: string
  craftStrategy?: CraftStrategy
  plans: PlanOption[]
  warnings: string[]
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
  craftStrategy?: CraftStrategy
  homeWorldId: number
  maxMoves: number
  worlds: PlanModelWorld[]
  items: PlanModelItem[]
  demands: PlanModelDemand[]
  qualityOverrides?: Record<string, Quality>
  recipes: PlanModelRecipe[]
  lots: PlanModelLot[]
  vendors: PlanModelVendor[]
  warnings: string[]
}
