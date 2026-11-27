import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { PlanModelResponse } from '../api/types'
import type { SolverFailureError } from '../solver/client'
import type { SolverRequest, SolverResponse } from '../solver/protocol'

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

class FakeWorker {
  static instances: FakeWorker[] = []

  onmessage: ((event: MessageEvent<SolverResponse>) => void) | null = null
  onerror: ((event: ErrorEvent) => void) | null = null
  posted: SolverRequest[] = []
  terminated = false

  constructor() {
    FakeWorker.instances.push(this)
  }

  postMessage(message: SolverRequest) {
    this.posted.push(message)
  }

  terminate() {
    this.terminated = true
  }

  emit(message: SolverResponse) {
    this.onmessage?.({ data: message } as MessageEvent<SolverResponse>)
  }
}

beforeEach(() => {
  FakeWorker.instances = []
  vi.resetModules()
  vi.stubGlobal('Worker', FakeWorker)
})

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
    const { SolverFailureError, solveInWorker } = await import('../solver/client')

    const outcome = solveInWorker(model(), { maxMoves: 4 })
    await expect(outcome).rejects.toBeInstanceOf(SolverFailureError)
    await outcome.catch((error: SolverFailureError) => {
      expect(error.code).toBe('solver')
      expect(error.message).toContain('unsupported')
    })
  })

  it('cancels with a message, keeps the worker alive and ignores late results', async () => {
    const { SolverCancelledError, cancelWorkerSolve, solveInWorker } = await import(
      '../solver/client'
    )

    const first = solveInWorker(model(), { maxMoves: 4 })
    const worker = FakeWorker.instances[0]
    expect(worker.posted[0]).toMatchObject({ type: 'solve', id: 1 })

    cancelWorkerSolve()
    await expect(first).rejects.toBeInstanceOf(SolverCancelledError)
    expect(worker.terminated).toBe(false)
    expect(worker.posted[1]).toEqual({ type: 'cancel', id: 1 })

    let progress = 0
    const second = solveInWorker(model(), {
      maxMoves: 4,
      onProgress: () => {
        progress += 1
      },
    })

    // No new Worker (and no WASM reload), and the id advanced.
    expect(FakeWorker.instances).toHaveLength(1)
    expect(worker.posted[2]).toMatchObject({ type: 'solve', id: 2 })

    worker.emit({
      type: 'progress',
      id: 1,
      progress: { phase: 'solving', k: 1, total: 5 },
    })
    expect(progress).toBe(0)

    worker.emit({
      type: 'progress',
      id: 2,
      progress: { phase: 'solving', k: 2, total: 5 },
    })
    expect(progress).toBe(1)

    let settled = false
    void second.then(() => {
      settled = true
    })

    // Late result from the cancelled request must not reach the UI.
    worker.emit({
      type: 'result',
      id: 1,
      plans: [],
      truncated: false,
      cancelled: false,
      elapsedMs: 1,
      pricesAsOf: 'old',
      warnings: [],
    })
    await Promise.resolve()
    expect(settled).toBe(false)

    worker.emit({
      type: 'result',
      id: 2,
      plans: [],
      truncated: false,
      cancelled: false,
      elapsedMs: 2,
      pricesAsOf: 'new',
      warnings: [],
    })
    await expect(second).resolves.toMatchObject({ pricesAsOf: 'new' })
  })

  it('terminates only on dispose', async () => {
    const { disposeSolverWorker, solveInWorker } = await import('../solver/client')

    const pending = solveInWorker(model(), { maxMoves: 4 })
    const worker = FakeWorker.instances[0]
    disposeSolverWorker()

    expect(worker.terminated).toBe(true)
    await expect(pending).rejects.toMatchObject({ code: 'cancelled' })
  })
})
