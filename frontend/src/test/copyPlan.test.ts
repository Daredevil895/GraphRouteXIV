import type { TFunction } from 'i18next'
import { describe, expect, it } from 'vitest'

import type { PlanOption } from '../api/types'
import { buildPlanText } from '../lib/copyPlan'

const translations: Record<string, string> = {
  'app.name': 'FFXIV Market Planner',
  'results.copySummary': 'Moves: {{moves}} · Total: {{total}}',
  'results.copyVendors': 'NPC vendors',
  'results.copyCrafts': 'Crafts',
  'results.copyLeftovers': 'Leftovers',
  'results.copyCraftLine': '{{name}} ×{{runs}} ({{produced}} pcs)',
}

function fakeT(key: string, options?: Record<string, unknown>): string {
  const template = translations[key] ?? key
  if (!options) {
    return template
  }
  return template.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(options[name] ?? ''))
}

const t = fakeT as unknown as TFunction

const plan: PlanOption = {
  moves: 2,
  totalCost: 1131,
  purchases: [
    {
      worldId: 0,
      world: 'NPC vendor',
      itemId: 5371,
      itemName: 'Walnut Lumber',
      quantity: 3,
      unitPrice: 219,
      lineTotal: 657,
    },
    {
      worldId: 56,
      world: 'Phoenix',
      itemId: 5371,
      itemName: 'Walnut Lumber',
      quantity: 1,
      unitPrice: 474,
      lineTotal: 474,
    },
  ],
  crafts: [{ itemId: 5371, itemName: 'Walnut Lumber', runs: 3, yield: 1, produced: 3 }],
  leftovers: [{ itemId: 1, itemName: 'Wind Shard', quantity: 2 }],
  worlds: ['Omega', 'Phoenix'],
}

describe('buildPlanText', () => {
  it('separates vendors from world groups and includes crafts and leftovers', () => {
    const text = buildPlanText(plan, '2026-11-26T00:10:00Z', {
      t,
      locale: 'en',
      gilLabel: 'gil',
    })

    const vendorIndex = text.indexOf('NPC vendors')
    const phoenixIndex = text.indexOf('Phoenix')
    const craftsIndex = text.indexOf('Crafts')

    expect(vendorIndex).toBeGreaterThan(-1)
    expect(phoenixIndex).toBeGreaterThan(vendorIndex)
    expect(craftsIndex).toBeGreaterThan(phoenixIndex)

    expect(text).toContain('Moves: 2 · Total: 1,131 gil')
    expect(text).toContain('  3x Walnut Lumber — 657 gil')
    expect(text).toContain('  1x Walnut Lumber — 474 gil')
    expect(text).toContain('  Walnut Lumber ×3 (3 pcs)')
    expect(text).toContain('  Wind Shard ×2')
  })

  it('does not duplicate vendor purchases under a world', () => {
    const text = buildPlanText(plan, '2026-11-26T00:10:00Z', {
      t,
      locale: 'en',
      gilLabel: 'gil',
    })

    expect(text.match(/3x Walnut Lumber/g)).toHaveLength(1)
  })
})
