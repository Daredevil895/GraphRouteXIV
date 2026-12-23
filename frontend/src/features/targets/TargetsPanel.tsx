import { useTranslation } from 'react-i18next'

import { ItemIcon } from '../../components/ItemIcon'
import { TrashIcon } from '../../components/Icons'
import type { Quality } from '../../api/types'
import { usePlannerStore, type LockMode } from '../../store/planner'
import styles from './TargetsPanel.module.css'

const LOCK_OPTIONS: LockMode[] = ['AUTO', 'BUY', 'CRAFT']

export function TargetsPanel() {
  const { t } = useTranslation()
  const targets = usePlannerStore((store) => store.targets)
  const craftStrategy = usePlannerStore((store) => store.craftStrategy)
  const removeTarget = usePlannerStore((store) => store.removeTarget)
  const setQuantity = usePlannerStore((store) => store.setQuantity)
  const setLock = usePlannerStore((store) => store.setLock)
  const setTargetQuality = usePlannerStore((store) => store.setTargetQuality)

  const lockLabel = (lock: LockMode) => {
    if (lock === 'BUY') {
      return t('targets.lockBuy')
    }
    if (lock === 'CRAFT') {
      return t('targets.lockCraft')
    }
    return t('targets.lockAuto')
  }

  return (
    <section className="card" aria-labelledby="targets-title">
      <div className="cardHeader">
        <h2 id="targets-title" className="cardTitle">
          {t('targets.title')}
        </h2>
      </div>

      <div className="cardBody">
        {targets.length === 0 ? (
          <p className="hint">{t('targets.empty')}</p>
        ) : (
          <ul className={styles.list}>
            {targets.map((target) => (
              <li key={target.itemId} className={styles.item}>
                <div className={styles.head}>
                  <ItemIcon src={target.iconUrl} size={39} />
                  <span className={styles.name} title={target.name}>
                    {target.name}
                  </span>
                  <button
                    type="button"
                    className="btn btnIcon btnDanger"
                    onClick={() => removeTarget(target.itemId)}
                    aria-label={t('targets.remove', { name: target.name })}
                    title={t('targets.remove', { name: target.name })}
                  >
                    <TrashIcon size={16} />
                  </button>
                </div>

                <div className={styles.controls}>
                  <label className={styles.control}>
                    <span className="label">{t('targets.quantity')}</span>
                    <input
                      type="number"
                      className="input"
                      min={1}
                      max={999}
                      value={target.quantity}
                      aria-label={`${t('targets.quantity')}: ${target.name}`}
                      onChange={(event) => setQuantity(target.itemId, Number(event.target.value))}
                    />
                  </label>

                  <div className={styles.control}>
                    <span className="label">{t('targets.quality')}</span>
                    <div
                      className={styles.segment}
                      role="radiogroup"
                      aria-label={`${t('targets.quality')}: ${target.name}`}
                    >
                      {(['NQ', 'HQ'] as Quality[]).map((quality) => {
                        const hqDisabled = quality === 'HQ' && !target.canBeHq
                        const selected = target.quality === quality
                        return (
                          <label
                            key={quality}
                            className={
                              selected
                                ? `${styles.segmentOption} ${styles.segmentOptionActive}`
                                : hqDisabled
                                  ? `${styles.segmentOption} ${styles.segmentOptionDisabled}`
                                  : styles.segmentOption
                            }
                            title={hqDisabled ? t('targets.hqUnavailable') : undefined}
                          >
                            <input
                              type="radio"
                              name={`target-quality-${target.itemId}`}
                              value={quality}
                              checked={selected}
                              disabled={hqDisabled}
                              title={
                                hqDisabled ? t('targets.hqUnavailable') : undefined
                              }
                              onChange={() => setTargetQuality(target.itemId, quality)}
                            />
                            <span>
                              {quality === 'NQ'
                                ? t('targets.qualityNq')
                                : t('targets.qualityHq')}
                            </span>
                          </label>
                        )
                      })}
                    </div>
                  </div>

                  {craftStrategy !== 'MANUAL' ? (
                    <label className={styles.control}>
                      <span className="label">{t('targets.mode')}</span>
                      <select
                        className="select"
                        value={target.lock}
                        aria-label={`${t('targets.mode')}: ${target.name}`}
                        onChange={(event) => setLock(target.itemId, event.target.value as LockMode)}
                      >
                        {LOCK_OPTIONS.map((lock) => (
                          <option key={lock} value={lock}>
                            {lockLabel(lock)}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
