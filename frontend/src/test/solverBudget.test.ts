import { describe, expect, it } from 'vitest'

import {
  DEFAULT_TIME_LIMIT_SEC,
  MAX_SOLVE_BUDGET_MS,
  defaultBudgetMs,
} from '../solver/budget'

describe('solver budget', () => {
  it('uses 0.5 s per K from contract v2', () => {
    expect(DEFAULT_TIME_LIMIT_SEC).toBe(0.5)
  })

  it('reserves at least 12 s and covers (maxMoves + 1) * 0.5 s + 4 s', () => {
    expect(defaultBudgetMs(0)).toBe(12_000)
    expect(defaultBudgetMs(8)).toBe(12_000)
    expect(defaultBudgetMs(20)).toBe(14_500)
    expect(defaultBudgetMs(30)).toBe(19_500)
  })

  it('caps the budget at 60 s', () => {
    expect(MAX_SOLVE_BUDGET_MS).toBe(60_000)
    // (100 + 1) * 500 + 4_000 = 54_500, still below the cap.
    expect(defaultBudgetMs(100)).toBe(54_500)
    // First maxMoves that crosses the cap: 113 * 500 + 4_000 = 60_500.
    expect(defaultBudgetMs(112)).toBe(60_000)
    expect(defaultBudgetMs(1_000)).toBe(60_000)
  })
})
