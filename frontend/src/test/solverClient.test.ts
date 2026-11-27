import { afterEach, describe, expect, it, vi } from 'vitest'

import type { PlanModelResponse } from '../api/types'
import { SolverFailureError, solveInWorker } from '../solver/client'

function model(): PlanModelResponse {
  return {
    pricesAsOf: '2026-11-27T00:00:00.000Z',
    homeWorldId: 39,
    maxMoves: 4,
    worlds: [],
    items: [],
    demands: [],
    recipes: [],
    lots: [],
    vendors: [],
    warnings: [],
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('solver worker client', () => {
  it('maps a module-Worker constructor failure to a solver error', async () => {
    vi.stubGlobal(
      'Worker',
      class {
        constructor() {
          throw new Error('module workers are unsupported')
        }
      },
    )

    const outcome = solveInWorker(model(), { maxMoves: 4 })
    await expect(outcome).rejects.toBeInstanceOf(SolverFailureError)
    await outcome.catch((error: SolverFailureError) => {
      expect(error.code).toBe('solver')
      expect(error.message).toContain('unsupported')
    })
  })
})
