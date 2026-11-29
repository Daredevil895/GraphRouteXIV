/** Market tax on FFXIV market-board purchases. NPC vendors never charge it. */
export const DEFAULT_MARKET_TAX_PERCENT = 5

/**
 * The server's tax is 5%, and older backends omit the field entirely. Clamp to
 * the known range so a malformed value cannot make the objective nonsensical.
 */
export function resolveMarketTaxPercent(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_MARKET_TAX_PERCENT
  }
  return Math.min(DEFAULT_MARKET_TAX_PERCENT, Math.max(0, value))
}

/** Tax for one line: `floor(lineTotal * percent / 100)`, in whole gil. */
export function marketTaxFor(lineTotal: number, percent: number): number {
  return Math.floor((lineTotal * percent) / 100)
}
