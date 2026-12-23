import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { ItemIcon } from '../../components/ItemIcon'
import { useItemIcons } from '../../hooks/useItemIcons'
import { usePlannerStore } from '../../store/planner'
import styles from './HqMaterialsPanel.module.css'

/**
 * Wide HQ-materials strip above the Pareto/plan grid: every tile is one
 * HQ-capable material from the store, and selecting a tile means buying that
 * material as HQ. The parent (ResultsPanel) hides the whole strip when the
 * model offers no material options at all; the branch below is the same empty
 * state for anyone rendering this component directly.
 */
export function HqMaterialsPanel() {
  const { t } = useTranslation()
  const materialOptions = usePlannerStore((store) => store.materialOptions)
  const qualityOverrides = usePlannerStore((store) => store.qualityOverrides)
  const setQualityOverride = usePlannerStore((store) => store.setQualityOverride)
  const clearQualityOverrides = usePlannerStore((store) => store.clearQualityOverrides)

  const knownIcons = useMemo(() => {
    const map = new Map<number, string>()
    for (const item of materialOptions) {
      if (item.iconUrl) {
        map.set(item.itemId, item.iconUrl)
      }
    }
    return map
  }, [materialOptions])

  const icons = useItemIcons(
    materialOptions.map((item) => item.itemId),
    knownIcons,
  )

  if (materialOptions.length === 0) {
    return (
      <p className={styles.empty} role="status">
        {t('results.hqMaterialsNone')}
      </p>
    )
  }

  const hqCount = materialOptions.reduce(
    (count, item) => count + (qualityOverrides[item.itemId] === 'HQ' ? 1 : 0),
    0,
  )

  return (
    <details className={styles.strip}>
      <summary className={styles.summary}>
        <h2 id="hq-materials-title" className={styles.title}>
          {t('results.hqMaterials')}
          <span className="badge">{`${hqCount}/${materialOptions.length}`}</span>
        </h2>
      </summary>
      <div className={styles.body}>
        <div className={styles.head}>
          <p className="hint">{t('results.hqMaterialsHint')}</p>
          <button
            type="button"
            className={`btn ${styles.clear}`}
            onClick={clearQualityOverrides}
            disabled={hqCount === 0}
          >
            {t('results.hqMaterialsClear')}
          </button>
        </div>
        <ul className={styles.tiles}>
          {materialOptions.map((item) => {
            const isHq = qualityOverrides[item.itemId] === 'HQ'
            return (
              <li key={item.itemId} className={styles.tileItem}>
                <button
                  type="button"
                  className={`${styles.tile} ${isHq ? styles.tileActive : ''}`}
                  aria-pressed={isHq}
                  title={item.name}
                  onClick={() => setQualityOverride(item.itemId, !isHq)}
                >
                  <ItemIcon src={icons.get(item.itemId) ?? null} size={20} />
                  <span className={styles.tileName}>{item.name}</span>
                </button>
              </li>
            )
          })}
        </ul>
      </div>
    </details>
  )
}
