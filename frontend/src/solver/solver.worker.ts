import { solvePareto, SolverInfeasibleError } from './solve'
import type { SolverRequest, SolverResponse } from './protocol'

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<SolverRequest>) => void) | null
  postMessage: (message: SolverResponse) => void
}

/**
 * Cancelling is per request id: a new solve can start while the previous one
 * is still winding down, and the old solve must not cancel the new one.
 */
const cancelled = new Set<number>()

scope.onmessage = (event: MessageEvent<SolverRequest>) => {
  const data = event.data

  if (data.type === 'cancel') {
    cancelled.add(data.id)
    return
  }
  if (data.type !== 'solve') {
    return
  }

  const id = data.id
  cancelled.delete(id)

  void solvePareto(data.model, {
    maxMoves: data.maxMoves,
    timeLimitSec: data.timeLimitSec,
    budgetMs: data.budgetMs,
    limits: data.limits,
    isCancelled: () => cancelled.has(id),
    onProgress: (progress) => {
      scope.postMessage({ type: 'progress', id, progress })
    },
  })
    .then((outcome) => {
      scope.postMessage({
        type: 'result',
        id,
        plans: outcome.plans,
        truncated: outcome.truncated,
        cancelled: outcome.cancelled,
        elapsedMs: outcome.elapsedMs,
        pricesAsOf: data.model.pricesAsOf,
        warnings: data.model.warnings ?? [],
      })
    })
    .catch((error: unknown) => {
      if (error instanceof SolverInfeasibleError) {
        scope.postMessage({ type: 'error', id, code: 'infeasible', message: error.message })
        return
      }
      scope.postMessage({
        type: 'error',
        id,
        code: 'solver',
        message: error instanceof Error ? error.message : String(error),
      })
    })
}
