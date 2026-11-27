import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'

import { QualityBadge } from '../../components/QualityBadge'
import type { UnavailableItem } from '../../api/types'
import type { ItemsUnavailableState } from '../../store/planner'
import styles from './UnavailableDialog.module.css'

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

interface UnavailableDialogProps {
  state: ItemsUnavailableState
  onCraft: () => void
  onClose: () => void
  onUseNq?: () => void
}

function reasonText(item: UnavailableItem, t: TFunction): string {
  switch (item.reason) {
    case 'NO_MARKET_OR_VENDOR':
      return t('errors.itemsUnavailableReason')
    case 'NO_HQ_LISTINGS':
      return t('errors.itemsUnavailableReasonNoHq')
    case 'NOT_TRADEABLE':
      return t('errors.itemsUnavailableReasonNotTradeable')
    default:
      // Older servers may send an unknown reason string; show it verbatim.
      return item.reason
  }
}

export function UnavailableDialog({ state, onCraft, onClose, onUseNq }: UnavailableDialogProps) {
  const { t } = useTranslation()
  const hasNoHq = state.items.some((item) => item.reason === 'NO_HQ_LISTINGS')
  const dialogRef = useRef<HTMLDivElement>(null)
  const restoreFocusRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    restoreFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null

    const dialog = dialogRef.current
    const focusables = (): HTMLElement[] =>
      dialog
        ? Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
            (element) => !element.hasAttribute('disabled'),
          )
        : []

    // Initial focus on the first action button, as required for a modal.
    focusables()[0]?.focus()

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
        return
      }
      if (event.key !== 'Tab') {
        return
      }

      const items = focusables()
      if (items.length === 0) {
        event.preventDefault()
        return
      }
      const first = items[0]
      const last = items[items.length - 1]
      const active = document.activeElement
      const inside = active instanceof Node && dialog?.contains(active)

      if (event.shiftKey && (active === first || !inside)) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && (active === last || !inside)) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      restoreFocusRef.current?.focus()
    }
  }, [onClose])

  return (
    <div className={styles.overlay} role="presentation" onMouseDown={onClose}>
      <div
        ref={dialogRef}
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
              <span className={styles.reason}>{reasonText(item, t)}</span>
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
          {hasNoHq && onUseNq ? (
            <button type="button" className="btn btnPrimary" onClick={onUseNq}>
              {t('errors.itemsUnavailableUseNq')}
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
