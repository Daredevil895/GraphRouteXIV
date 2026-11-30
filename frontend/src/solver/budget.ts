/** Per-K HiGHS time limit from contract v2 (§7). */
export const DEFAULT_TIME_LIMIT_SEC = 0.5

/** Hard cap for the overall solve budget, whatever `maxMoves` asks for. */
export const MAX_SOLVE_BUDGET_MS = 60_000

/**
 * Overall solve budget: `min(60 s, max(12 s, (maxMoves + 1) * 0.5 s + 4 s))`.
 * Keeps the last (cheapest) K value reachable for the current 30-move cap;
 * anything past ~112 moves is capped so a solve cannot hang the tab.
 */
export function defaultBudgetMs(maxMoves: number): number {
  return Math.min(
    MAX_SOLVE_BUDGET_MS,
    Math.max(12_000, (Math.max(0, maxMoves) + 1) * 500 + 4_000),
  )
}
