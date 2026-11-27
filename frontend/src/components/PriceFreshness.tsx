import { useTranslation } from 'react-i18next'

import { formatDateTime, formatTime, minutesSince } from '../lib/format'
import { ClockIcon } from './Icons'
import styles from './PriceFreshness.module.css'

interface PriceFreshnessProps {
  pricesAsOf: string | null
  /** Round 3: when the markets themselves were last uploaded; nullable/absent. */
  marketDataAsOf?: string | null
  now: number
}

function validIso(value: string | null | undefined): string | null {
  return value && !Number.isNaN(Date.parse(value)) ? value : null
}

export function PriceFreshness({
  pricesAsOf,
  marketDataAsOf,
  now,
}: PriceFreshnessProps) {
  const { t, i18n } = useTranslation()

  if (!pricesAsOf) {
    return null
  }

  const minutes = minutesSince(pricesAsOf, now)
  const age = minutes < 1 ? t('prices.justNow') : t('prices.minutesAgo', { count: minutes })
  const level = minutes >= 10 ? 'old' : minutes >= 5 ? 'warn' : 'fresh'
  const listings = validIso(marketDataAsOf)
  const title = listings
    ? `${formatDateTime(pricesAsOf, i18n.language)} · ${formatDateTime(listings, i18n.language)}`
    : formatDateTime(pricesAsOf, i18n.language)

  return (
    <span
      className={`${styles.pill} ${styles[level]}`}
      title={title}
      data-testid="price-freshness"
    >
      <ClockIcon size={16} />
      <span>
        {listings
          ? t('prices.receivedAt', { time: formatTime(pricesAsOf, i18n.language) })
          : t('prices.badge', { time: formatTime(pricesAsOf, i18n.language) })}
      </span>
      {listings ? (
        <span className={styles.listings} data-testid="price-listings">
          · {t('prices.listingsAsOf', { time: formatTime(listings, i18n.language) })}
        </span>
      ) : null}
      <span className={styles.age}>· {age}</span>
    </span>
  )
}
