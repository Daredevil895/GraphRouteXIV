import type { TFunction } from 'i18next'
import { describe, expect, it } from 'vitest'

import type { PlanOption } from '../api/types'
import { buildPlanText } from '../lib/copyPlan'

const translations: Record<string, string> = {
  'app.name': 'FFXIV Market Planner',
  'results.copySummary': 'Moves: {{moves}} · Total: {{total}}',
  'results.tax': 'Tax',
  'results.copyVendors': 'NPC vendors',
  'results.copyCrafts': 'Crafts',
  'results.copyLeftovers': 'Leftovers',
  'results.copyCraftLine': '{{name}} ×{{runs}} ({{produced}} pcs)',
  'common.hq': 'HQ',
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
  // 657 vendor + 474 market + 23 tax.
  totalCost: 1154,
  purchases: [
    {
      worldId: 0,
      world: 'NPC vendor',
      itemId: 5371,
      itemName: 'Walnut Lumber',
      quantity: 3,
      unitPrice: 219,
      lineTotal: 657,
      tax: 0,
      totalWithTax: 657,
      hq: false,
      vendor: null,
    },
    {
      worldId: 56,
      world: 'Phoenix',
      itemId: 5371,
      itemName: 'Walnut Lumber',
      quantity: 1,
      unitPrice: 474,
      lineTotal: 474,
      tax: 23,
      totalWithTax: 497,
      hq: false,
      vendor: null,
    },
  ],
  crafts: [
    {
      itemId: 5371,
      itemName: 'Walnut Lumber',
      recipeId: 1056,
      hq: false,
      runs: 3,
      yield: 1,
      produced: 3,
      ingredients: [],
    },
  ],
  leftovers: [{ itemId: 1, itemName: 'Wind Shard', quantity: 2, hq: false }],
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

    expect(text).toContain('Moves: 2 · Total: 1,154 gil')
    expect(text).toContain('Tax: 23 gil')
    expect(text).toContain('  3x Walnut Lumber — 657 gil')
    // Market lines show the tax-inclusive total (474 + 23).
    expect(text).toContain('  1x Walnut Lumber — 497 gil')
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

  it('marks HQ items and vendor locations', () => {
    const hqPlan: PlanOption = {
      ...plan,
      purchases: [
        {
          worldId: 0,
          world: 'NPC vendor',
          itemId: 4868,
          itemName: 'Gysahl Greens',
          quantity: 5,
          unitPrice: 36,
          lineTotal: 180,
          tax: 0,
          totalWithTax: 180,
          hq: true,
          vendor: {
            npcId: 1001276,
            npcName: 'Maisenta',
            npcTitle: 'Black Rabbit Traders',
            zoneId: 52,
            zone: 'New Gridania',
            mapId: 2,
            x: 11.52,
            y: 11.29,
          },
        },
      ],
      crafts: [],
      leftovers: [{ itemId: 1, itemName: 'Wind Shard', quantity: 2, hq: true }],
    }

    const text = buildPlanText(hqPlan, '2026-11-26T00:10:00Z', {
      t,
      locale: 'en',
      gilLabel: 'gil',
    })

    expect(text).toContain('5x Gysahl Greens [HQ] — 180 gil @ Maisenta · New Gridania · 11.52 / 11.29')
    expect(text).toContain('Wind Shard [HQ] ×2')
  })
})
