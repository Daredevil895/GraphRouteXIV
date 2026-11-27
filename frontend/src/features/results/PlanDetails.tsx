import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { PlanOption, Purchase, Quality } from '../../api/types'
import { CheckIcon, CopyIcon } from '../../components/Icons'
import { ItemIcon } from '../../components/ItemIcon'
import { QualityBadge } from '../../components/QualityBadge'
import { useItemIcons } from '../../hooks/useItemIcons'
import { copyText } from '../../lib/clipboard'
import { buildPlanText } from '../../lib/copyPlan'
import { formatGil, formatNumber } from '../../lib/format'
import { purchaseLocation } from '../../lib/vendor'
import type { Target } from '../../store/planner'
import { CraftTree } from './CraftTree'
import styles from './ResultsPanel.module.css'

interface PlanDetailsProps {
  plan: PlanOption
  index: number
  pricesAsOf: string
  homeWorldName: string | null
  targets: Target[]
  qualityOverrides: Record<number, Quality>
}

interface PurchaseGroupProps {
  title: string
  purchases: Purchase[]
  home: boolean
  icons: Map<number, string>
}

interface ItemCellProps {
  itemId: number
  name: string
  icons: Map<number, string>
  hq: boolean
  subline?: string
}

function ItemCell({ itemId, name, icons, hq, subline }: ItemCellProps) {
  const icon = icons.get(itemId)
  return (
    <span className={styles.itemCell}>
      {icon ? <ItemIcon src={icon} size={31} /> : null}
      <span className={styles.itemText}>
        <span className={styles.itemName}>
          {name}
          <QualityBadge hq={hq} />
        </span>
        {subline ? (
          <span className={styles.itemSub} data-testid="purchase-location">
            {subline}
          </span>
        ) : null}
      </span>
    </span>
  )
}

function PurchaseGroup({ title, purchases, home, icons }: PurchaseGroupProps) {
  const { t, i18n } = useTranslation()
  const total = purchases.reduce((sum, purchase) => sum + purchase.lineTotal, 0)

  return (
    <div className={styles.group}>
      <div className={styles.groupHead}>
        <span className={styles.groupTitle}>{title}</span>
        {home ? <span className="badge badgeAccent">{t('results.home')}</span> : null}
        <span className={styles.groupTotal}>
          {formatGil(total, i18n.language, t('common.gil'))}
        </span>
      </div>
      <table className="table">
        <caption className="srOnly">{title}</caption>
        <thead>
          <tr>
            <th scope="col">{t('results.colItem')}</th>
            <th scope="col" className="num">
              {t('results.colQty')}
            </th>
            <th scope="col" className="num">
              {t('results.colUnit')}
            </th>
            <th scope="col" className="num">
              {t('results.colTotal')}
            </th>
          </tr>
        </thead>
        <tbody>
          {purchases.map((purchase, position) => (
            <tr key={`${purchase.worldId}-${purchase.itemId}-${purchase.hq}-${position}`}>
              <td>
                <ItemCell
                  itemId={purchase.itemId}
                  name={purchase.itemName}
                  icons={icons}
                  hq={purchase.hq}
                  subline={
                    purchase.worldId === 0 ? purchaseLocation(purchase) : undefined
                  }
                />
              </td>
              <td className="num">{formatNumber(purchase.quantity, i18n.language)}</td>
              <td className="num">
                {formatGil(purchase.unitPrice, i18n.language, t('common.gil'))}
              </td>
              <td className="num">
                {formatGil(purchase.lineTotal, i18n.language, t('common.gil'))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function PlanDetails({
  plan,
  index,
  pricesAsOf,
  homeWorldName,
  targets,
  qualityOverrides,
}: PlanDetailsProps) {
  const { t, i18n } = useTranslation()
  const [copied, setCopied] = useState(false)
  const icons = useItemIcons([
    ...targets.map((target) => target.itemId),
    ...plan.purchases.map((purchase) => purchase.itemId),
    ...plan.crafts.map((craft) => craft.itemId),
    ...plan.crafts.flatMap((craft) => craft.ingredients.map((ingredient) => ingredient.itemId)),
    ...plan.leftovers.map((leftover) => leftover.itemId),
  ])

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

  const orderedWorlds = [
    ...plan.worlds.filter((world) => byWorld.has(world)),
    ...[...byWorld.keys()].filter((world) => !plan.worlds.includes(world)),
  ]

  const onCopy = async () => {
    const text = buildPlanText(plan, pricesAsOf, {
      t,
      locale: i18n.language,
      gilLabel: t('common.gil'),
    })
    const ok = await copyText(text)
    if (ok) {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    }
  }

  return (
    <section className="card" aria-labelledby="plan-details-title">
      <div className="cardHeader">
        <h2 id="plan-details-title" className="cardTitle">
          {t('results.planLabel', { index: index + 1 })}
        </h2>
        <button type="button" className="btn" onClick={() => void onCopy()}>
          {copied ? <CheckIcon size={15} /> : <CopyIcon size={15} />}
          {copied ? t('results.copied') : t('results.copy')}
        </button>
      </div>

      <div className="cardBody">
        <div className={styles.summary}>
          <div className={styles.summaryItem}>
            <span className={styles.summaryLabel}>{t('results.summaryTotal')}</span>
            <span className={`${styles.summaryValue} ${styles.summaryAccent}`}>
              {formatGil(plan.totalCost, i18n.language, t('common.gil'))}
            </span>
          </div>
          <div className={styles.summaryItem}>
            <span className={styles.summaryLabel}>{t('results.summaryMoves')}</span>
            <span className={`${styles.summaryValue} num`}>{formatNumber(plan.moves, i18n.language)}</span>
          </div>
          <div className={styles.summaryItem}>
            <span className={styles.summaryLabel}>{t('results.summaryWorlds')}</span>
            <span className={styles.chips}>
              {plan.worlds.length === 0 ? (
                <span className="muted">{t('common.dash')}</span>
              ) : (
                plan.worlds.map((world) => (
                  <span
                    key={world}
                    className={`badge ${world === homeWorldName ? 'badgeAccent' : ''}`}
                  >
                    {world}
                    {world === homeWorldName ? ` · ${t('results.home')}` : ''}
                  </span>
                ))
              )}
            </span>
          </div>
        </div>

        <CraftTree
          plan={plan}
          targets={targets}
          icons={icons}
          qualityOverrides={qualityOverrides}
        />

        <h3 className={styles.sectionTitle}>{t('results.purchases')}</h3>
        {plan.purchases.length === 0 ? (
          <p className="hint">{t('results.nothingToBuy')}</p>
        ) : (
          <>
            {vendors.length > 0 ? (
              <PurchaseGroup
                title={t('results.vendors')}
                purchases={vendors}
                home={false}
                icons={icons}
              />
            ) : null}
            {orderedWorlds.map((world) => (
              <PurchaseGroup
                key={world}
                title={world}
                purchases={byWorld.get(world) ?? []}
                home={world === homeWorldName}
                icons={icons}
              />
            ))}
          </>
        )}

        <h3 className={styles.sectionTitle}>{t('results.crafts')}</h3>
        {plan.crafts.length === 0 ? (
          <p className="hint">{t('results.noCrafts')}</p>
        ) : (
          <table className="table">
            <caption className="srOnly">{t('results.crafts')}</caption>
            <thead>
              <tr>
                <th scope="col">{t('results.colItem')}</th>
                <th scope="col" className="num">
                  {t('results.colRuns')}
                </th>
                <th scope="col" className="num">
                  {t('results.colOutput')}
                </th>
              </tr>
            </thead>
            <tbody>
              {plan.crafts.map((craft) => (
                <tr key={`${craft.recipeId}-${craft.hq}`}>
                  <td>
                    <ItemCell
                      itemId={craft.itemId}
                      name={craft.itemName}
                      icons={icons}
                      hq={craft.hq}
                    />
                  </td>
                  <td className="num">{formatNumber(craft.runs, i18n.language)}</td>
                  <td className="num">{formatNumber(craft.produced, i18n.language)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <h3 className={styles.sectionTitle}>{t('results.leftovers')}</h3>
        {plan.leftovers.length === 0 ? (
          <p className="hint">{t('results.noLeftovers')}</p>
        ) : (
          <ul className={styles.leftovers}>
            {plan.leftovers.map((leftover) => (
              <li key={`${leftover.itemId}-${leftover.hq}`} className={styles.leftover}>
                <ItemCell
                  itemId={leftover.itemId}
                  name={leftover.itemName}
                  icons={icons}
                  hq={leftover.hq}
                />
                <span className="num">× {formatNumber(leftover.quantity, i18n.language)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
