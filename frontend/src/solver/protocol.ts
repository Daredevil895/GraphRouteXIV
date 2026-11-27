import type { PlanModelResponse, PlanOption } from '../api/types'
import type { SolverLimits } from './limits'
import type { SolveProgress } from './solve'

export type SolverRequest =
  | {
      type: 'solve'
      /** Monotonic request id; late messages for cancelled requests are ignored. */
      id: number
      model: PlanModelResponse
      maxMoves: number
      timeLimitSec: number
      budgetMs: number
      limits?: SolverLimits
    }
  | { type: 'cancel'; id: number }

export type SolverResponse =
  | { type: 'progress'; id: number; progress: SolveProgress }
  | {
      type: 'result'
      id: number
      plans: PlanOption[]
      truncated: boolean
      cancelled: boolean
      elapsedMs: number
      pricesAsOf: string
      warnings: string[]
    }
  | { type: 'error'; id: number; code: 'infeasible' | 'solver'; message: string }
