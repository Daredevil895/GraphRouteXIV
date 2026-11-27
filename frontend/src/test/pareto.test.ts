import { describe, expect, it } from 'vitest'

import type { ParetoPoint } from '../lib/pareto'
import { filterDominated, filterDominatedIndexed, isDominated } from '../lib/pareto'

describe('Pareto dominance filter', () => {
  it('drops a point dominated by fewer/equal moves and lower/equal cost', () => {
    const points: ParetoPoint[] = [
      { moves: 3, totalCost: 500 },
      { moves: 3, totalCost: 400 },
      { moves: 5, totalCost: 300 },
    ]

    expect(filterDominated(points)).toEqual([
      { moves: 3, totalCost: 400 },
      { moves: 5, totalCost: 300 },
    ])
  })

  it('drops a point dominated by a cheaper route with fewer moves', () => {
    const points: ParetoPoint[] = [
      { moves: 2, totalCost: 900 },
      { moves: 4, totalCost: 800 },
      { moves: 5, totalCost: 850 },
    ]

    expect(filterDominated(points)).toEqual([
      { moves: 2, totalCost: 900 },
      { moves: 4, totalCost: 800 },
    ])
  })

  it('keeps non-dominated points and duplicates', () => {
    const points: ParetoPoint[] = [
      { moves: 0, totalCost: 1000 },
      { moves: 3, totalCost: 500 },
      { moves: 3, totalCost: 500 },
    ]

    expect(filterDominated(points)).toHaveLength(3)
  })

  it('does not treat a point as dominated by itself', () => {
    const point = { moves: 1, totalCost: 10 }
    expect(isDominated(point, [point])).toBe(false)
  })

  it('keeps the original index for selection state', () => {
    const points: ParetoPoint[] = [
      { moves: 2, totalCost: 900 },
      { moves: 3, totalCost: 800 },
      { moves: 3, totalCost: 700 },
    ]

    expect(filterDominatedIndexed(points)).toEqual([
      { plan: { moves: 2, totalCost: 900 }, index: 0 },
      { plan: { moves: 3, totalCost: 700 }, index: 2 },
    ])
  })
})
