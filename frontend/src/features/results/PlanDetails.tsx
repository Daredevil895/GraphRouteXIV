import { useEffect, useState } from 'react'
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

interface PurchaseEntry {
  purchase: Purchase
  /** Stable index into `plan.purchases`; key for the "bought" checklist. */
  index: number
}

interface PurchaseGroupProps {
  title: string
  entries: PurchaseEntry[]
  home: boolean
  icons: Map<number, string>
  bought: Set<string>
  onToggle: (key: string) => void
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
      {icon ? <ItemIcon src={icon} size={39} /> : null}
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

function PurchaseGroup({
  title,
  entries,
  home,
  icons,
  bought,
  onToggle,
}: PurchaseGroupProps) {
  const { t, i18n } = useTranslation()
  const total = entries.reduce((sum, entry) => sum + entry.purchase.totalWithTax, 0)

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
            <th scope="col" className={styles.checkCell}>
              <span className="srOnly">{t('results.boughtColumn')}</span>
            </th>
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
          {entries.map(({ purchase, index }) => {
            const key = String(index)
            const isBought = bought.has(key)
            return (
              <tr key={key} className={isBought ? styles.boughtRow : undefined}>
                <td className={styles.checkCell}>
                  <input
                    type="checkbox"
                    checked={isBought}
                    onChange={() => onToggle(key)}
                    aria-label={t('results.bought', { name: purchase.itemName })}
                  />
                </td>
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
                <td
                  className="num"
                  title={
                    purchase.tax > 0
                      ? `${t('results.tax')}: ${formatGil(
                          purchase.tax,
                          i18n.language,
                          t('common.gil'),
                        )}`
                      : undefined
                  }
                >
                  {formatGil(purchase.totalWithTax, i18n.language, t('common.gil'))}
                </td>
              </tr>
            )
          })}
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
  // Local "bought" checklist: purely visual, never feeds totals or the solver.
  const [bought, setBought] = useState<Set<string>>(() => new Set())

  // A recalculated (or different) plan invalidates the checklist.
  useEffect(() => {
    setBought(new Set())
  }, [plan])

  const toggleBought = (key: string) => {
    setBought((previous) => {
      const next = new Set(previous)
      if (next.has(key)) {
        next.delete(key)
      } else {
        next.add(key)
      }
      return next
    })
  }

  let remainingTotal = 0
  let boughtCount = 0
  let totalTax = 0
  plan.purchases.forEach((purchase, purchaseIndex) => {
    totalTax += purchase.tax
    if (bought.has(String(purchaseIndex))) {
      boughtCount += 1
    } else {
      remainingTotal += purchase.totalWithTax
    }
  })
  // Visible as soon as anything is checked, including the all-bought state (0 left).
  const showRemaining = boughtCount > 0

  const icons = useItemIcons([
    ...targets.map((target) => target.itemId),
    ...plan.purchases.map((purchase) => purchase.itemId),
    ...plan.crafts.map((craft) => craft.itemId),
    ...plan.crafts.flatMap((craft) => craft.ingredients.map((ingredient) => ingredient.itemId)),
    ...plan.leftovers.map((leftover) => leftover.itemId),
  ])

  const vendors: PurchaseEntry[] = []
  const byWorld = new Map<string, PurchaseEntry[]>()
  plan.purchases.forEach((purchase, purchaseIndex) => {
    const entry: PurchaseEntry = { purchase, index: purchaseIndex }
    if (purchase.worldId === 0) {
      vendors.push(entry)
      return
    }
    const group = byWorld.get(purchase.world)
    if (group) {
      group.push(entry)
    } else {
      byWorld.set(purchase.world, [entry])
    }
  })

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
        <div
          className={`${styles.summary}${totalTax > 0 ? '' : ` ${styles.summaryNoTax}`}`}
        >
          <div className={styles.summaryItem}>
            <span className={styles.summaryLabel}>{t('results.summaryTotal')}</span>
            <span className={`${styles.summaryValue} ${styles.summaryAccent}`}>
              {formatGil(plan.totalCost, i18n.language, t('common.gil'))}
            </span>
          </div>
          {totalTax > 0 ? (
            <div className={styles.summaryItem}>
              <span className={styles.summaryLabel}>{t('results.tax')}</span>
              <span className={`${styles.summaryValue} num`}>
                {formatGil(totalTax, i18n.language, t('common.gil'))}
              </span>
            </div>
          ) : null}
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
        {showRemaining ? (
          <p className={styles.remaining}>
            {t('results.remaining', {
              total: formatGil(remainingTotal, i18n.language, t('common.gil')),
            })}
          </p>
        ) : null}
        {plan.purchases.length === 0 ? (
          <p className="hint">{t('results.nothingToBuy')}</p>
        ) : (
          <>
            {vendors.length > 0 ? (
              <PurchaseGroup
                title={t('results.vendors')}
                entries={vendors}
                home={false}
                icons={icons}
                bought={bought}
                onToggle={toggleBought}
              />
            ) : null}
            {orderedWorlds.map((world) => (
              <PurchaseGroup
                key={world}
                title={world}
                entries={byWorld.get(world) ?? []}
                home={world === homeWorldName}
                icons={icons}
                bought={bought}
                onToggle={toggleBought}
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
