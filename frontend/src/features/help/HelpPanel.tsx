import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import styles from './HelpPanel.module.css'

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

interface HelpSection {
  title: string
  items: string[]
}

export function HelpPanel({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const sections = t('help.sections', { returnObjects: true }) as HelpSection[]
  const dialogRef = useRef<HTMLDivElement>(null)
  const restoreFocusRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    restoreFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const dialog = dialogRef.current
    const focusables = (): HTMLElement[] =>
      dialog
        ? Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
            (element) => !element.hasAttribute('disabled'),
          )
        : []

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
      document.body.style.overflow = previousOverflow
      restoreFocusRef.current?.focus()
    }
  }, [onClose])

  return (
    <div className={styles.overlay} role="presentation" onMouseDown={onClose}>
      <div
        ref={dialogRef}
        id="help-dialog"
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="help-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className={styles.hero}>
          <div className={styles.heroText}>
            <h2 id="help-title" className={styles.title}>
              {t('help.title')}
            </h2>
            <p className={styles.lead}>{t('help.lead')}</p>
          </div>
          <button type="button" className="btn" onClick={onClose}>
            {t('help.close')}
          </button>
        </div>

        <div className={styles.grid}>
          {sections.map((section, index) => {
            const List = index === 0 ? 'ol' : 'ul'
            return (
              <article key={section.title} className={styles.section}>
                <h3 className={styles.sectionTitle}>
                  <span className={styles.number} aria-hidden="true">
                    {index + 1}
                  </span>
                  {section.title}
                </h3>
                <List className={styles.list}>
                  {section.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </List>
              </article>
            )
          })}
        </div>
      </div>
    </div>
  )
}
