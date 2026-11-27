import { solvePareto, SolverInfeasibleError } from './solve'
import type { SolverRequest, SolverResponse } from './protocol'

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<SolverRequest>) => void) | null
  postMessage: (message: SolverResponse) => void
}

let cancelled = false

scope.onmessage = (event: MessageEvent<SolverRequest>) => {
  const data = event.data

  if (data.type === 'cancel') {
    cancelled = true
    return
  }
  if (data.type !== 'solve') {
    return
  }

  cancelled = false

  void solvePareto(data.model, {
    maxMoves: data.maxMoves,
    timeLimitSec: data.timeLimitSec,
    budgetMs: data.budgetMs,
    isCancelled: () => cancelled,
    onProgress: (progress) => {
      scope.postMessage({ type: 'progress', progress })
    },
  })
    .then((outcome) => {
      scope.postMessage({
        type: 'result',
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
        scope.postMessage({ type: 'error', code: 'infeasible', message: error.message })
        return
      }
      scope.postMessage({
        type: 'error',
        code: 'solver',
        message: error instanceof Error ? error.message : String(error),
      })
    })
}
