import type { PlanModelResponse, PlanOption } from '../api/types'
import { DEFAULT_TIME_LIMIT_SEC, defaultBudgetMs } from './budget'
import type { SolverRequest, SolverResponse } from './protocol'
import type { SolveProgress } from './solve'

export interface WorkerSolveOptions {
  maxMoves: number
  timeLimitSec?: number
  budgetMs?: number
  onProgress?: (progress: SolveProgress) => void
}

export interface WorkerSolveResult {
  plans: PlanOption[]
  truncated: boolean
  cancelled: boolean
  elapsedMs: number
  pricesAsOf: string
  warnings: string[]
}

export class SolverFailureError extends Error {
  readonly code: 'infeasible' | 'solver'

  constructor(code: 'infeasible' | 'solver', message: string) {
    super(message)
    this.name = 'SolverFailureError'
    this.code = code
  }
}

export class SolverCancelledError extends Error {
  readonly code = 'cancelled'

  constructor() {
    super('Solver cancelled')
    this.name = 'SolverCancelledError'
  }
}

interface PendingSolve {
  resolve: (result: WorkerSolveResult) => void
  reject: (error: Error) => void
  onProgress?: (progress: SolveProgress) => void
}

let worker: Worker | null = null
let pending: PendingSolve | null = null

function workerFailure(error: unknown): SolverFailureError {
  if (error instanceof SolverFailureError) {
    return error
  }
  const message =
    error instanceof Error && error.message
      ? error.message
      : 'Could not start the solver worker (module workers may be unsupported)'
  return new SolverFailureError('solver', message)
}

function ensureWorker(): Worker {
  if (worker) {
    return worker
  }

  let instance: Worker
  try {
    instance = new Worker(new URL('./solver.worker.ts', import.meta.url), {
      type: 'module',
    })
  } catch (error) {
    // Converting here makes the store map this to `kind: 'solver'` so the
    // "Calculate on server" fallback stays available.
    throw workerFailure(error)
  }

  instance.onmessage = (event: MessageEvent<SolverResponse>) => {
    const message = event.data
    if (!pending) {
      return
    }

    if (message.type === 'progress') {
      pending.onProgress?.(message.progress)
      return
    }

    const current = pending
    pending = null

    if (message.type === 'result') {
      current.resolve({
        plans: message.plans,
        truncated: message.truncated,
        cancelled: message.cancelled,
        elapsedMs: message.elapsedMs,
        pricesAsOf: message.pricesAsOf,
        warnings: message.warnings,
      })
      return
    }

    current.reject(new SolverFailureError(message.code, message.message))
  }

  instance.onerror = (event) => {
    const current = pending
    pending = null
    worker = null
    instance.terminate()
    current?.reject(
      new SolverFailureError('solver', event.message || 'Solver worker failed'),
    )
  }

  worker = instance
  return instance
}

export function solveInWorker(
  model: PlanModelResponse,
  options: WorkerSolveOptions,
): Promise<WorkerSolveResult> {
  if (pending) {
    return Promise.reject(new SolverFailureError('solver', 'A solve is already running'))
  }

  let instance: Worker
  try {
    instance = ensureWorker()
  } catch (error) {
    // Keep the promise contract even when the Worker constructor throws.
    return Promise.reject(workerFailure(error))
  }

  return new Promise<WorkerSolveResult>((resolve, reject) => {
    pending = { resolve, reject, onProgress: options.onProgress }

    const request: SolverRequest = {
      type: 'solve',
      model,
      maxMoves: options.maxMoves,
      timeLimitSec: options.timeLimitSec ?? DEFAULT_TIME_LIMIT_SEC,
      budgetMs: options.budgetMs ?? defaultBudgetMs(options.maxMoves),
    }

    instance.postMessage(request)
  })
}

export function cancelWorkerSolve(): void {
  if (!pending) {
    return
  }

  const current = pending
  pending = null

  worker?.terminate()
  worker = null

  current.reject(new SolverCancelledError())
}
