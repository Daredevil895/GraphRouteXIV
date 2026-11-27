export interface ParetoPoint {
  moves: number
  totalCost: number
}

/**
 * A point is dominated when another point is no worse on both axes and strictly
 * better on at least one. Duplicates (same moves and cost) do not dominate each
 * other and are kept.
 */
export function isDominated(point: ParetoPoint, others: ParetoPoint[]): boolean {
  return others.some(
    (candidate) =>
      candidate !== point &&
      candidate.moves <= point.moves &&
      candidate.totalCost <= point.totalCost &&
      (candidate.moves < point.moves || candidate.totalCost < point.totalCost),
  )
}

/** Keeps the original order while dropping dominated points (same as the server). */
export function filterDominated<T extends ParetoPoint>(points: T[]): T[] {
  return points.filter((point) => !isDominated(point, points))
}

export interface IndexedParetoPoint<T extends ParetoPoint> {
  plan: T
  index: number
}

/**
 * Filters dominated plans and keeps the original array index so selection state
 * in the store can still address the unfiltered list.
 */
export function filterDominatedIndexed<T extends ParetoPoint>(
  points: T[],
): IndexedParetoPoint<T>[] {
  return points
    .map((plan, index) => ({ plan, index }))
    .filter((entry) => !isDominated(entry.plan, points))
}
