import type { PlanModelLot, PlanModelRecipe, PlanModelResponse } from '../api/types'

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

export interface MipLotRef {
  column: number
  lot: PlanModelLot
}

export interface MipVendorRef {
  column: number
  itemId: number
  price: number
}

export interface MipRecipeRef {
  column: number
  recipe: PlanModelRecipe
}

export interface MipWorldRef {
  column: number
  worldId: number
  isMateria: boolean
}

export interface BuiltMip {
  raw: RawModelLike
  routeRow: number
  lots: MipLotRef[]
  vendors: MipVendorRef[]
  recipes: MipRecipeRef[]
  worlds: MipWorldRef[]
  itemIds: number[]
  itemNames: Map<number, string>
  demand: Map<number, number>
  worldNames: Map<number, string>
  worldDataCenters: Map<number, string>
  homeWorldId: number
}

interface Row {
  lower: number
  upper: number
  entries: Map<number, number>
}

const MAX_RUNS = 999
const MAX_VENDOR_QUANTITY = 999
const MAX_EU_WORLDS = 15
const MAX_MATERIA_WORLDS = 5

export function buildMip(model: PlanModelResponse, maxMoves: number): BuiltMip {
  const homeWorldId = model.homeWorldId
  const itemNames = new Map(model.items.map((item) => [item.itemId, item.name]))
  const demand = new Map(model.items.map((item) => [item.itemId, item.demand]))
  const worldNames = new Map(model.worlds.map((world) => [world.id, world.name]))
  const worldDataCenters = new Map(model.worlds.map((world) => [world.id, world.dataCenterId]))

  // Items: model items first, then anything referenced by lots/recipes/vendors.
  const itemIds: number[] = []
  const seenItems = new Set<number>()
  const addItem = (itemId: number) => {
    if (!seenItems.has(itemId)) {
      seenItems.add(itemId)
      itemIds.push(itemId)
    }
  }
  for (const item of model.items) {
    addItem(item.itemId)
  }
  for (const lot of model.lots) {
    addItem(lot.itemId)
  }
  for (const recipe of model.recipes) {
    addItem(recipe.resultItemId)
    for (const ingredient of recipe.ingredients) {
      addItem(ingredient.itemId)
    }
  }
  for (const vendor of model.vendors) {
    addItem(vendor.itemId)
  }

  // Columns: x(lots), v(vendors), u(recipes), y(worlds), anyEu, anyMat, both.
  const lotRefs: MipLotRef[] = model.lots.map((lot, index) => ({ column: index, lot }))
  let nextColumn = lotRefs.length

  const vendorRefs: MipVendorRef[] = model.vendors.map((vendor) => {
    const ref = { column: nextColumn, itemId: vendor.itemId, price: vendor.price }
    nextColumn += 1
    return ref
  })

  const recipeRefs: MipRecipeRef[] = model.recipes.map((recipe) => {
    const ref = { column: nextColumn, recipe }
    nextColumn += 1
    return ref
  })

  const lotWorldIds = new Set<number>()
  for (const lot of model.lots) {
    if (lot.worldId !== homeWorldId) {
      lotWorldIds.add(lot.worldId)
    }
  }

  const worldRefs: MipWorldRef[] = []
  const worldColumn = new Map<number, number>()
  const addWorld = (worldId: number, isMateria: boolean) => {
    if (worldColumn.has(worldId)) {
      return
    }
    const column = nextColumn
    nextColumn += 1
    worldColumn.set(worldId, column)
    worldRefs.push({ column, worldId, isMateria })
  }

  for (const world of model.worlds) {
    if (world.id === homeWorldId || !lotWorldIds.has(world.id)) {
      continue
    }
    addWorld(world.id, world.dataCenterId === 'materia')
  }
  for (const worldId of lotWorldIds) {
    if (!worldColumn.has(worldId)) {
      addWorld(worldId, worldDataCenters.get(worldId) === 'materia')
    }
  }

  const anyEuColumn = nextColumn
  nextColumn += 1
  const anyMatColumn = nextColumn
  nextColumn += 1
  const bothColumn = nextColumn
  nextColumn += 1
  const numCol = nextColumn

  const colCost = new Float64Array(numCol)
  const colLower = new Float64Array(numCol)
  const colUpper = new Float64Array(numCol)
  const integrality = new Int32Array(numCol)

  for (const ref of lotRefs) {
    colCost[ref.column] = ref.lot.total
    colLower[ref.column] = 0
    colUpper[ref.column] = 1
    integrality[ref.column] = 1
  }
  for (const ref of vendorRefs) {
    colCost[ref.column] = ref.price
    colLower[ref.column] = 0
    colUpper[ref.column] = MAX_VENDOR_QUANTITY
    integrality[ref.column] = 1
  }
  for (const ref of recipeRefs) {
    colCost[ref.column] = 0
    colLower[ref.column] = 0
    colUpper[ref.column] = MAX_RUNS
    integrality[ref.column] = 1
  }
  for (const ref of worldRefs) {
    colCost[ref.column] = 0
    colLower[ref.column] = 0
    colUpper[ref.column] = 1
    integrality[ref.column] = 1
  }
  for (const column of [anyEuColumn, anyMatColumn, bothColumn]) {
    colCost[column] = 0
    colLower[column] = 0
    colUpper[column] = 1
    integrality[column] = 1
  }

  const rows: Row[] = []
  const balanceRow = new Map<number, Row>()
  for (const itemId of itemIds) {
    const row: Row = {
      lower: demand.get(itemId) ?? 0,
      upper: HIGHS_INF,
      entries: new Map(),
    }
    balanceRow.set(itemId, row)
    rows.push(row)
  }

  // Supply >= consumption + demand.
  for (const ref of recipeRefs) {
    const resultRow = balanceRow.get(ref.recipe.resultItemId)
    if (resultRow) {
      resultRow.entries.set(
        ref.column,
        (resultRow.entries.get(ref.column) ?? 0) + ref.recipe.yield,
      )
    }
    for (const ingredient of ref.recipe.ingredients) {
      const ingredientRow = balanceRow.get(ingredient.itemId)
      if (ingredientRow) {
        ingredientRow.entries.set(
          ref.column,
          (ingredientRow.entries.get(ref.column) ?? 0) - ingredient.amount,
        )
      }
    }
  }
  for (const ref of lotRefs) {
    const row = balanceRow.get(ref.lot.itemId)
    if (row) {
      row.entries.set(ref.column, (row.entries.get(ref.column) ?? 0) + ref.lot.quantity)
    }
  }
  for (const ref of vendorRefs) {
    const row = balanceRow.get(ref.itemId)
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

  const euWorlds = worldRefs.filter((world) => !world.isMateria)
  const materiaWorlds = worldRefs.filter((world) => world.isMateria)

  const addRouteRow = (eu: number, materia: number, anyEu: number, anyMat: number, both: number) => {
    const entries = new Map<number, number>()
    for (const world of euWorlds) {
      entries.set(world.column, eu)
    }
    for (const world of materiaWorlds) {
      entries.set(world.column, materia)
    }
    if (anyEu !== 0) {
      entries.set(anyEuColumn, anyEu)
    }
    if (anyMat !== 0) {
      entries.set(anyMatColumn, anyMat)
    }
    if (both !== 0) {
      entries.set(bothColumn, both)
    }
    rows.push({ lower: -HIGHS_INF, upper: 0, entries })
  }

  // m <= 15 * anyEu
  addRouteRow(1, 0, -MAX_EU_WORLDS, 0, 0)
  // m >= anyEu
  addRouteRow(-1, 0, 1, 0, 0)
  // k <= 5 * anyMat
  addRouteRow(0, 1, 0, -MAX_MATERIA_WORLDS, 0)
  // k >= anyMat
  addRouteRow(0, -1, 0, 1, 0)
  // both <= anyEu
  addRouteRow(0, 0, -1, 0, 1)
  // both <= anyMat
  addRouteRow(0, 0, 0, -1, 1)
  // both >= anyEu + anyMat - 1
  {
    const entries = new Map<number, number>([
      [anyEuColumn, 1],
      [anyMatColumn, 1],
      [bothColumn, -1],
    ])
    rows.push({ lower: -HIGHS_INF, upper: 1, entries })
  }

  // route = m + k + anyEu + 7*anyMat - both <= K
  const routeRow = rows.length
  {
    const entries = new Map<number, number>()
    for (const world of worldRefs) {
      entries.set(world.column, 1)
    }
    entries.set(anyEuColumn, 1)
    entries.set(anyMatColumn, 7)
    entries.set(bothColumn, -1)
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
    lots: lotRefs,
    vendors: vendorRefs,
    recipes: recipeRefs,
    worlds: worldRefs,
    itemIds,
    itemNames,
    demand,
    worldNames,
    worldDataCenters,
    homeWorldId,
  }
}
