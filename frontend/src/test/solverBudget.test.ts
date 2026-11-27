import { describe, expect, it } from 'vitest'

import { DEFAULT_TIME_LIMIT_SEC, defaultBudgetMs } from '../solver/budget'

describe('solver budget', () => {
  it('uses 0.5 s per K from contract v2', () => {
    expect(DEFAULT_TIME_LIMIT_SEC).toBe(0.5)
  })

  it('reserves at least 12 s and covers (maxMoves + 1) * 0.5 s + 4 s', () => {
    expect(defaultBudgetMs(0)).toBe(12_000)
    expect(defaultBudgetMs(8)).toBe(12_000)
    expect(defaultBudgetMs(20)).toBe(14_500)
  })
})
