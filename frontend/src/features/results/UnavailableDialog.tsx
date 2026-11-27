import { useTranslation } from 'react-i18next'

import { QualityBadge } from '../../components/QualityBadge'
import type { ItemsUnavailableState } from '../../store/planner'
import styles from './UnavailableDialog.module.css'

interface UnavailableDialogProps {
  state: ItemsUnavailableState
  onCraft: () => void
  onClose: () => void
}

export function UnavailableDialog({ state, onCraft, onClose }: UnavailableDialogProps) {
  const { t } = useTranslation()

  return (
    <div className={styles.overlay} role="presentation" onMouseDown={onClose}>
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="items-unavailable-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <h2 id="items-unavailable-title" className={styles.title}>
          {t('errors.itemsUnavailableTitle')}
        </h2>
        <p className={styles.text}>{t('errors.itemsUnavailableText')}</p>

        <ul className={styles.list}>
          {state.items.map((item) => (
            <li key={`${item.itemId}-${item.hq}`} className={styles.item}>
              <span className={styles.itemName}>
                {item.name}
                <QualityBadge hq={item.hq} />
              </span>
              <span className={styles.reason}>
                {item.reason === 'NO_MARKET_OR_VENDOR'
                  ? t('errors.itemsUnavailableReason')
                  : item.reason}
              </span>
            </li>
          ))}
        </ul>

        {state.canCraftFallback ? (
          <p className="hint">{t('errors.itemsUnavailableHint')}</p>
        ) : null}

        <div className={styles.actions}>
          {state.canCraftFallback ? (
            <button type="button" className="btn btnPrimary" onClick={onCraft}>
              {t('errors.itemsUnavailableCraft')}
            </button>
          ) : null}
          <button type="button" className="btn" onClick={onClose}>
            {t('errors.itemsUnavailableClose')}
          </button>
        </div>
      </div>
    </div>
  )
}
