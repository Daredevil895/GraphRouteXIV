import { useTranslation } from 'react-i18next'

import { formatDateTime, formatTime, minutesSince } from '../lib/format'
import { ClockIcon } from './Icons'
import styles from './PriceFreshness.module.css'

interface PriceFreshnessProps {
  pricesAsOf: string | null
  now: number
}

export function PriceFreshness({ pricesAsOf, now }: PriceFreshnessProps) {
  const { t, i18n } = useTranslation()

  if (!pricesAsOf) {
    return null
  }

  const minutes = minutesSince(pricesAsOf, now)
  const age = minutes < 1 ? t('prices.justNow') : t('prices.minutesAgo', { count: minutes })
  const level = minutes >= 10 ? 'old' : minutes >= 5 ? 'warn' : 'fresh'

  return (
    <span
      className={`${styles.pill} ${styles[level]}`}
      title={formatDateTime(pricesAsOf, i18n.language)}
      data-testid="price-freshness"
    >
      <ClockIcon size={16} />
      <span>{t('prices.badge', { time: formatTime(pricesAsOf, i18n.language) })}</span>
      <span className={styles.age}>· {age}</span>
    </span>
  )
}
