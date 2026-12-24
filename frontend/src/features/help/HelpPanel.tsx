import { useTranslation } from 'react-i18next'

import styles from './HelpPanel.module.css'

interface HelpSection {
  title: string
  items: string[]
}

export function HelpPanel({ onBack }: { onBack: () => void }) {
  const { t } = useTranslation()
  const sections = t('help.sections', { returnObjects: true }) as HelpSection[]

  return (
    <section className={`card ${styles.panel}`} aria-labelledby="help-title">
      <div className={styles.hero}>
        <div className={styles.heroText}>
          <h1 id="help-title" className={styles.title}>
            {t('help.title')}
          </h1>
          <p className={styles.lead}>{t('help.lead')}</p>
        </div>
        <button type="button" className="btn" onClick={onBack}>
          {t('help.back')}
        </button>
      </div>

      <div className={styles.grid}>
        {sections.map((section, index) => {
          const List = index === 0 ? 'ol' : 'ul'
          return (
            <article key={section.title} className={styles.section}>
              <h2 className={styles.sectionTitle}>
                <span className={styles.number} aria-hidden="true">
                  {index + 1}
                </span>
                {section.title}
              </h2>
              <List className={styles.list}>
                {section.items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </List>
            </article>
          )
        })}
      </div>
    </section>
  )
}
