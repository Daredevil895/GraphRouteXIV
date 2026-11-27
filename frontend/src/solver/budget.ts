/** Per-K HiGHS time limit from contract v2 (§7). */
export const DEFAULT_TIME_LIMIT_SEC = 0.5

/**
 * Overall solve budget: `max(12 s, (maxMoves + 1) * 0.5 s + 4 s)`.
 * Keeps the last (cheapest) K value reachable for `maxMoves = 20`.
 */
export function defaultBudgetMs(maxMoves: number): number {
  return Math.max(12_000, (Math.max(0, maxMoves) + 1) * 500 + 4_000)
}
