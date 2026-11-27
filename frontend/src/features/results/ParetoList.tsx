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
              <th scope="col" className="srOnly">
                {t('results.selectPlan', { index: '' })}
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
            {rows.map(({ plan, index }) => (
              <tr
                key={`${plan.moves}-${plan.totalCost}-${index}`}
                className={index === selected ? styles.selectedRow : undefined}
                onClick={() => onSelect(index)}
              >
                <td className={styles.radioCell}>
                  <input
                    type="radio"
                    name="pareto-plan"
                    checked={index === selected}
                    onChange={() => onSelect(index)}
                    aria-label={t('results.selectPlan', { index: index + 1 })}
                  />
                </td>
                <td className={styles.movesCell}>{formatNumber(plan.moves, i18n.language)}</td>
                <td className="num">{formatGil(plan.totalCost, i18n.language, t('common.gil'))}</td>
                <td className={styles.worldsCell} title={plan.worlds.join(', ')}>
                  {plan.worlds.join(' · ') || t('common.dash')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
