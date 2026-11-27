import { useTranslation } from 'react-i18next'

interface QualityBadgeProps {
  hq: boolean
}

export function QualityBadge({ hq }: QualityBadgeProps) {
  const { t } = useTranslation()
  return (
    <span className={`badge ${hq ? 'badgeHq' : 'badgeNq'}`}>
      {hq ? t('common.hq') : t('common.nq')}
    </span>
  )
}
