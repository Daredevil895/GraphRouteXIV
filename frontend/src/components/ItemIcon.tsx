import { useState } from 'react'

import { resolveApiUrl } from '../api/client'

interface ItemIconProps {
  src: string | null
  size?: number
}

/**
 * Neutral placeholder shown when the icon URL is missing or the image fails
 * to load. Inline SVG via `data:` keeps the CSP (`img-src 'self' data:`) and
 * avoids a broken-image glyph without changing the element size.
 */
const FALLBACK_ICON = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28">' +
    '<rect width="28" height="28" rx="5" fill="#3a3a3f"/>' +
    '<path d="M8 19l4-6 3 4 2-2 3 4z" fill="#77777f"/>' +
    '</svg>',
)}`

export function ItemIcon({ src, size = 28 }: ItemIconProps) {
  const resolved = resolveApiUrl(src)
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const failed = resolved === undefined || failedSrc === resolved

  return (
    <img
      className="itemIcon"
      src={failed ? FALLBACK_ICON : resolved}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      data-fallback={failed ? 'true' : undefined}
      onError={() => setFailedSrc(resolved ?? '')}
    />
  )
}
