import type { PlanModelResponse, PlanOption } from '../api/types'
import type { SolveProgress } from './solve'

export type SolverRequest =
  | {
      type: 'solve'
      model: PlanModelResponse
      maxMoves: number
      timeLimitSec: number
      budgetMs: number
    }
  | { type: 'cancel' }

export type SolverResponse =
  | { type: 'progress'; progress: SolveProgress }
  | {
      type: 'result'
      plans: PlanOption[]
      truncated: boolean
      cancelled: boolean
      elapsedMs: number
      pricesAsOf: string
      warnings: string[]
    }
  | { type: 'error'; code: 'infeasible' | 'solver'; message: string }
