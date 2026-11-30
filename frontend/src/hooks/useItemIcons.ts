import { useEffect, useMemo, useState } from 'react'

import { fetchItem, resolveApiUrl } from '../api/client'

const iconCache = new Map<number, string>()
const inflight = new Map<number, Promise<string>>()
const CONCURRENCY = 6

function loadIcon(itemId: number): Promise<string> {
  const existing = inflight.get(itemId)
  if (existing) {
    return existing
  }

  const request = fetchItem(itemId)
    .then((item) => resolveApiUrl(item.iconUrl) ?? '')
    .catch(() => '')
    .finally(() => {
      inflight.delete(itemId)
    })

  inflight.set(itemId, request)
  return request
}

/**
 * Loads item icons for result rows from GET /api/v1/items/{id}.
 * Results are cached for the whole session; failures are cached as empty.
 *
 * `knownIcons` (e.g. the plan model's `itemId -> iconUrl`) seeds the cache
 * during render so only IDs without a known icon hit the network. Empty URLs
 * are skipped and fall through to the fetch path.
 */
export function useItemIcons(
  itemIds: number[],
  knownIcons?: Map<number, string>,
): Map<number, string> {
  if (knownIcons) {
    for (const [id, iconUrl] of knownIcons) {
      const resolved = resolveApiUrl(iconUrl)
      if (resolved) {
        iconCache.set(id, resolved)
      }
    }
  }

  const idsKey = [...new Set(itemIds)].sort((left, right) => left - right).join(',')
  const [version, setVersion] = useState(0)

  useEffect(() => {
    const ids = idsKey ? idsKey.split(',').map(Number) : []
    const missing = ids.filter((id) => !iconCache.has(id))
    if (missing.length === 0) {
      return
    }

    let cancelled = false

    const load = async () => {
      let cursor = 0
      const worker = async () => {
        while (cursor < missing.length) {
          const id = missing[cursor]
          cursor += 1
          const icon = await loadIcon(id)
          iconCache.set(id, icon)
        }
      }

      await Promise.all(
        Array.from({ length: Math.min(CONCURRENCY, missing.length) }, () => worker()),
      )

      if (!cancelled) {
        setVersion((current) => current + 1)
      }
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [idsKey])

  return useMemo(() => {
    void version
    const icons = new Map<number, string>()
    for (const id of idsKey ? idsKey.split(',').map(Number) : []) {
      const icon = iconCache.get(id)
      if (icon) {
        icons.set(id, icon)
      }
    }
    return icons
  }, [idsKey, version])
}
