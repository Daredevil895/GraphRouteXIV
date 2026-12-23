import { useRef, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'

import type { PlanOption } from '../../api/types'
import { formatGil, formatNumber } from '../../lib/format'
import { filterDominatedIndexed } from '../../lib/pareto'
import styles from './ResultsPanel.module.css'

interface ParetoListProps {
  plans: PlanOption[]
  selected: number
  onSelect: (index: number) => void
}

export function ParetoList({ plans, selected, onSelect }: ParetoListProps) {
  const { t, i18n } = useTranslation()
  // Defensive filter: the solver already drops dominated points, but a cached
  // or server-provided list might still contain them.
  const rows = filterDominatedIndexed(plans)
  const rowRefs = useRef<Array<HTMLTableRowElement | null>>([])

  const selectedPosition = rows.findIndex((row) => row.index === selected)
  const tabbablePosition = selectedPosition >= 0 ? selectedPosition : 0
  const minCost = rows.length > 1 ? Math.min(...rows.map((row) => row.plan.totalCost)) : null
  const minMoves = rows.length > 1 ? Math.min(...rows.map((row) => row.plan.moves)) : null

  const rowTag = (plan: PlanOption): string | null => {
    if (minCost === null || minMoves === null) {
      return null
    }
    const cheapest = plan.totalCost === minCost
    const fewest = plan.moves === minMoves
    if (cheapest && fewest) {
      return t('results.tagBest')
    }
    if (cheapest) {
      return t('results.tagCheapest')
    }
    return fewest ? t('results.tagFewestMoves') : null
  }

  const selectAndFocus = (position: number) => {
    const row = rows[position]
    if (!row) {
      return
    }
    if (row.index !== selected) {
      onSelect(row.index)
    }
    rowRefs.current[position]?.focus()
  }

  const onRowKeyDown = (
    event: KeyboardEvent<HTMLTableRowElement>,
    position: number,
  ) => {
    switch (event.key) {
      case 'Enter':
      case ' ':
        event.preventDefault()
        onSelect(rows[position].index)
        break
      case 'ArrowDown':
      case 'ArrowRight':
        event.preventDefault()
        selectAndFocus(Math.min(rows.length - 1, position + 1))
        break
      case 'ArrowUp':
      case 'ArrowLeft':
        event.preventDefault()
        selectAndFocus(Math.max(0, position - 1))
        break
      case 'Home':
        event.preventDefault()
        selectAndFocus(0)
        break
      case 'End':
        event.preventDefault()
        selectAndFocus(rows.length - 1)
        break
      default:
        break
    }
  }

  return (
    <section className="card" aria-labelledby="pareto-title">
      <div className="cardHeader">
        <h2 id="pareto-title" className="cardTitle">
          Pareto
        </h2>
        <span className="badge">{rows.length}</span>
      </div>

      <div className={styles.paretoBody}>
        <table className="table">
          <caption className="srOnly">{t('results.title')}</caption>
          <thead>
            <tr>
              <th scope="col">
                <span className="srOnly">
                  {t('results.selectPlan', { index: '' })}
                </span>
              </th>
              <th scope="col" className={styles.movesCell}>
                {t('results.colMoves')}
              </th>
              <th scope="col" className="num">
                {t('results.colCost')}
              </th>
              <th scope="col">{t('results.colWorlds')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ plan, index }, position) => {
              const tag = rowTag(plan)
              return (
                <tr
                  key={`${plan.moves}-${plan.totalCost}-${index}`}
                  ref={(element) => {
                    rowRefs.current[position] = element
                  }}
                  className={index === selected ? styles.selectedRow : undefined}
                  tabIndex={position === tabbablePosition ? 0 : -1}
                  aria-current={index === selected ? 'true' : undefined}
                  onClick={() => onSelect(index)}
                  onKeyDown={(event) => onRowKeyDown(event, position)}
                >
                  <td className={styles.radioCell}>
                    <input
                      type="radio"
                      name="pareto-plan"
                      checked={index === selected}
                      onChange={() => onSelect(index)}
                      tabIndex={-1}
                      aria-label={t('results.selectPlan', { index: index + 1 })}
                    />
                  </td>
                  <td className={styles.movesCell}>{formatNumber(plan.moves, i18n.language)}</td>
                  <td className="num">
                    {formatGil(plan.totalCost, i18n.language, t('common.gil'))}
                    {tag ? <span className={styles.paretoTag}>{tag}</span> : null}
                  </td>
                  <td className={styles.worldsCell} title={plan.worlds.join(', ')}>
                    {plan.worlds.join(' · ') || t('common.dash')}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}
