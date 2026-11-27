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

export interface MetaResponse {
  patch: string | null
  importedAt: string | null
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

export type LockMode = 'BUY' | 'CRAFT'

export interface TargetRequest {
  itemId: number
  quantity: number
}

export interface PlanRequest {
  homeWorldId: number
  targets: TargetRequest[]
  maxMoves: number
  includeVendors: boolean
  locks?: Record<string, LockMode>
  refresh?: boolean
}

export interface Purchase {
  worldId: number
  world: string
  itemId: number
  itemName: string
  quantity: number
  unitPrice: number
  lineTotal: number
}

export interface CraftStep {
  itemId: number
  itemName: string
  runs: number
  yield: number
  produced: number
}

export interface Leftover {
  itemId: number
  itemName: string
  quantity: number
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
  plans: PlanOption[]
  warnings: string[]
}
