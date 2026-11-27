import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import type { CraftStep, Leftover, PlanOption, Purchase } from '../../api/types'
import { ItemIcon } from '../../components/ItemIcon'
import { QualityBadge } from '../../components/QualityBadge'
import { formatGil, formatNumber } from '../../lib/format'
import { purchaseLocation } from '../../lib/vendor'
import { skuKey } from '../../solver/model'
import type { Target } from '../../store/planner'
import styles from './CraftTree.module.css'

interface CraftTreeProps {
  plan: PlanOption
  targets: Target[]
  icons: Map<number, string>
  qualityOverrides: Record<number, 'NQ' | 'HQ'>
}

type Source = 'CRAFT' | 'BUY' | 'VENDOR' | 'LEFTOVER'

interface TreeNode {
  key: string
  itemId: number
  name: string
  hq: boolean
  quantity: number
  source: Source
  craft?: CraftStep
  purchases: Purchase[]
  leftover?: Leftover
  children: TreeNode[]
}

interface TreeContext {
  plan: PlanOption
  craftsBySku: Map<number, CraftStep>
  craftsByItem: Map<number, CraftStep>
  qualityOverrides: Record<number, 'NQ' | 'HQ'>
}

function pickCraft(context: TreeContext, itemId: number, hq: boolean): CraftStep | undefined {
  return context.craftsBySku.get(skuKey(itemId, hq)) ?? context.craftsByItem.get(itemId)
}

function purchasesFor(
  purchases: Purchase[],
  itemId: number,
  hq: boolean,
): Purchase[] {
  const exact = purchases.filter((purchase) => purchase.itemId === itemId && purchase.hq === hq)
  if (exact.length > 0) {
    return exact
  }
  return purchases.filter((purchase) => purchase.itemId === itemId)
}

function buildNode(
  context: TreeContext,
  itemId: number,
  name: string,
  hq: boolean,
  quantity: number,
  path: Set<number>,
  key: string,
): TreeNode {
  const craft = path.has(itemId) ? undefined : pickCraft(context, itemId, hq)
  if (craft) {
    const nextPath = new Set(path)
    nextPath.add(itemId)
    const children = craft.ingredients.map((ingredient, index) => {
      const ingredientHq = context.qualityOverrides[ingredient.itemId] === 'HQ'
      const required = ingredient.amount * craft.runs
      return buildNode(
        context,
        ingredient.itemId,
        ingredient.itemName,
        ingredientHq,
        required,
        nextPath,
        `${key}.${index}`,
      )
    })
    return {
      key,
      itemId,
      name,
      hq: craft.hq,
      quantity,
      source: 'CRAFT',
      craft,
      purchases: purchasesFor(context.plan.purchases, itemId, craft.hq),
      children,
    }
  }

  const purchases = purchasesFor(context.plan.purchases, itemId, hq)
  const leftover = context.plan.leftovers.find(
    (entry) => entry.itemId === itemId && entry.hq === hq,
  )
  const onlyVendor =
    purchases.length > 0 && purchases.every((purchase) => purchase.worldId === 0)
  const source: Source = purchases.length > 0 ? (onlyVendor ? 'VENDOR' : 'BUY') : 'LEFTOVER'

  return {
    key,
    itemId,
    name,
    hq: purchases[0]?.hq ?? hq,
    quantity,
    source,
    purchases,
    leftover,
    children: [],
  }
}

function worldSummary(purchases: Purchase[]): string {
  const worlds = [...new Set(purchases.map((purchase) => purchase.world))]
  return worlds.join(' · ')
}

interface NodeRowProps {
  node: TreeNode
  icons: Map<number, string>
  depth: number
}

function NodeView({ node, icons, depth }: NodeRowProps) {
  const { t, i18n } = useTranslation()
  const icon = icons.get(node.itemId)
  const sourceLabel =
    node.source === 'CRAFT'
      ? t('tree.craft')
      : node.source === 'VENDOR'
        ? t('tree.vendor')
        : node.source === 'LEFTOVER'
          ? t('tree.leftover')
          : t('tree.buy')

  const metaParts: string[] = []
  if (node.craft) {
    metaParts.push(
      t('tree.craftMeta', {
        runs: formatNumber(node.craft.runs, i18n.language),
        yield: formatNumber(node.craft.yield, i18n.language),
        produced: formatNumber(node.craft.produced, i18n.language),
      }),
    )
  }
  if (node.purchases.length > 0) {
    const total = node.purchases.reduce((sum, purchase) => sum + purchase.lineTotal, 0)
    metaParts.push(
      t('tree.buyMeta', {
        worlds: worldSummary(node.purchases),
        total: formatGil(total, i18n.language, t('common.gil')),
      }),
    )
    for (const purchase of node.purchases) {
      if (purchase.worldId === 0) {
        metaParts.push(purchaseLocation(purchase))
      }
    }
  }
  if (node.leftover && node.purchases.length === 0) {
    metaParts.push(
      t('tree.leftoverMeta', {
        quantity: formatNumber(node.leftover.quantity, i18n.language),
      }),
    )
  }

  const row = (
    <span className={styles.row}>
      {icon ? <ItemIcon src={icon} size={26} /> : null}
      <span className={styles.name}>
        {node.name}
        <QualityBadge hq={node.hq} />
      </span>
      <span className={styles.quantity}>× {formatNumber(node.quantity, i18n.language)}</span>
      <span className={`badge ${styles[`source${node.source}` as keyof typeof styles] ?? ''}`}>
        {sourceLabel}
      </span>
      {metaParts.length > 0 ? (
        <span className={styles.meta}>{metaParts.join(' · ')}</span>
      ) : null}
    </span>
  )

  if (node.children.length === 0) {
    return <li className={styles.leaf}>{row}</li>
  }

  return (
    <li className={styles.node}>
      <details open={depth < 2} className={styles.details}>
        <summary className={styles.summary}>{row}</summary>
        <ul className={styles.children}>
          {node.children.map((child) => (
            <NodeView
              key={child.key}
              node={child}
              icons={icons}
              depth={depth + 1}
            />
          ))}
        </ul>
      </details>
    </li>
  )
}

export function CraftTree({ plan, targets, icons, qualityOverrides }: CraftTreeProps) {
  const { t } = useTranslation()

  const roots = useMemo(() => {
    const context: TreeContext = {
      plan,
      craftsBySku: new Map(),
      craftsByItem: new Map(),
      qualityOverrides,
    }
    for (const craft of plan.crafts) {
      context.craftsBySku.set(skuKey(craft.itemId, craft.hq), craft)
      if (!context.craftsByItem.has(craft.itemId)) {
        context.craftsByItem.set(craft.itemId, craft)
      }
    }

    return targets.map((target, index) =>
      buildNode(
        context,
        target.itemId,
        target.name,
        target.quality === 'HQ',
        target.quantity,
        new Set(),
        `root-${target.itemId}-${index}`,
      ),
    )
  }, [plan, targets, qualityOverrides])

  if (roots.length === 0) {
    return null
  }

  return (
    <section className={styles.section} aria-labelledby="craft-tree-title">
      <h3 id="craft-tree-title" className={styles.title}>
        {t('tree.title')}
      </h3>
      <p className="hint">{t('tree.hint')}</p>
      <ul className={styles.tree}>
        {roots.map((root) => (
          <NodeView key={root.key} node={root} icons={icons} depth={0} />
        ))}
      </ul>
    </section>
  )
}
