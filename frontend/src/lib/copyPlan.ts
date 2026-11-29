import type { TFunction } from 'i18next'

import type { PlanOption, Purchase } from '../api/types'
import { formatDateTime, formatGil, formatNumber } from './format'
import { purchaseLocation } from './vendor'

interface CopyContext {
  t: TFunction
  locale: string
  gilLabel: string
}

function purchaseLine(purchase: Purchase, context: CopyContext): string {
  const hq = purchase.hq ? ` [${context.t('common.hq')}]` : ''
  const location = purchase.vendor ? ` @ ${purchaseLocation(purchase)}` : ''
  return `  ${purchase.quantity}x ${purchase.itemName}${hq} — ${formatGil(
    purchase.totalWithTax,
    context.locale,
    context.gilLabel,
  )}${location}`
}

export function buildPlanText(
  plan: PlanOption,
  pricesAsOf: string,
  context: CopyContext,
): string {
  const { t, locale, gilLabel } = context
  const lines: string[] = []

  lines.push(`${t('app.name')} — ${formatDateTime(pricesAsOf, locale)}`)
  lines.push(
    t('results.copySummary', {
      moves: plan.moves,
      total: formatGil(plan.totalCost, locale, gilLabel),
    }),
  )
  const totalTax = plan.purchases.reduce((sum, purchase) => sum + purchase.tax, 0)
  lines.push(`${t('results.tax')}: ${formatGil(totalTax, locale, gilLabel)}`)

  const vendors = plan.purchases.filter((purchase) => purchase.worldId === 0)
  const byWorld = new Map<string, Purchase[]>()
  for (const purchase of plan.purchases) {
    if (purchase.worldId === 0) {
      continue
    }
    const group = byWorld.get(purchase.world)
    if (group) {
      group.push(purchase)
    } else {
      byWorld.set(purchase.world, [purchase])
    }
  }

  if (vendors.length > 0) {
    lines.push('', t('results.copyVendors'))
    for (const purchase of vendors) {
      lines.push(purchaseLine(purchase, context))
    }
  }

  for (const [world, purchases] of byWorld) {
    lines.push('', world)
    for (const purchase of purchases) {
      lines.push(purchaseLine(purchase, context))
    }
  }

  if (plan.crafts.length > 0) {
    lines.push('', t('results.copyCrafts'))
    for (const craft of plan.crafts) {
      const hq = craft.hq ? ` [${t('common.hq')}]` : ''
      lines.push(
        `  ${t('results.copyCraftLine', {
          name: `${craft.itemName}${hq}`,
          runs: formatNumber(craft.runs, locale),
          produced: formatNumber(craft.produced, locale),
        })}`,
      )
    }
  }

  if (plan.leftovers.length > 0) {
    lines.push('', t('results.copyLeftovers'))
    for (const leftover of plan.leftovers) {
      const hq = leftover.hq ? ` [${t('common.hq')}]` : ''
      lines.push(`  ${leftover.itemName}${hq} ×${formatNumber(leftover.quantity, locale)}`)
    }
  }

  return lines.join('\n')
}
