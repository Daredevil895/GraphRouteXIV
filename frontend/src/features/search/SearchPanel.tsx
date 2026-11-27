import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { searchItems } from '../../api/client'
import type { ItemSummary } from '../../api/types'
import { ItemIcon } from '../../components/ItemIcon'
import { CheckIcon, PlusIcon, SearchIcon } from '../../components/Icons'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { FALLBACK_MAX_TARGETS, usePlannerStore } from '../../store/planner'
import styles from './SearchPanel.module.css'

interface SearchResult {
  query: string
  items: ItemSummary[]
}

export function SearchPanel() {
  const { t } = useTranslation()
  const [query, setQuery] = useState('')
  const trimmed = query.trim()
  const debounced = useDebouncedValue(trimmed, 300)
  const [result, setResult] = useState<SearchResult | null>(null)

  const targets = usePlannerStore((store) => store.targets)
  const maxTargets = usePlannerStore(
    (store) => store.meta?.limits?.maxTargets ?? FALLBACK_MAX_TARGETS,
  )
  const addTarget = usePlannerStore((store) => store.addTarget)
  const atLimit = targets.length >= maxTargets
  const active = debounced.length >= 2

  useEffect(() => {
    if (!active) {
      return
    }

    const controller = new AbortController()

    searchItems(debounced, controller.signal)
      .then((items) => setResult({ query: debounced, items }))
      .catch(() => {
        if (!controller.signal.aborted) {
          setResult({ query: debounced, items: [] })
        }
      })

    return () => controller.abort()
  }, [debounced, active])

  const loading = active && result?.query !== debounced
  const done = active && result?.query === debounced
  const shown = done && result ? result.items : []

  const addedIds = new Set(targets.map((target) => target.itemId))

  return (
    <section className="card" aria-labelledby="search-title">
      <div className="cardHeader">
        <h2 id="search-title" className="cardTitle">
          {t('search.title')}
        </h2>
        <span className="badge">
          {targets.length}/{maxTargets}
        </span>
      </div>

      <div className="cardBody">
        <div className={styles.searchWrap}>
          <SearchIcon className={styles.searchIcon} size={16} />
          <input
            type="search"
            className={`input ${styles.input}`}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('search.placeholder')}
            aria-label={t('search.placeholder')}
            autoComplete="off"
          />
        </div>

        {trimmed.length < 2 ? <p className={`hint ${styles.status}`}>{t('search.hint')}</p> : null}

        {loading ? (
          <p className={styles.status}>
            <span className="spinner" aria-hidden="true" />
            {t('search.hint')}
          </p>
        ) : null}

        {done && shown.length === 0 ? (
          <p className={styles.status}>{t('search.noResults')}</p>
        ) : null}

        <span className="srOnly" role="status" aria-live="polite" aria-atomic="true">
          {done
            ? shown.length > 0
              ? t('search.resultsCount', { count: shown.length })
              : t('search.noResults')
            : null}
        </span>

        {shown.length > 0 ? (
          <ul className={styles.results}>
            {shown.map((item) => {
              const added = addedIds.has(item.id)
              const blocked = !item.marketable
              const actionLabel = added
                ? `${t('search.added')}: ${item.name}`
                : blocked
                  ? t('search.notMarketableHint', { name: item.name })
                  : t('search.add', { name: item.name })
              return (
                <li key={item.id} className={styles.result}>
                  <ItemIcon src={item.iconUrl} size={42} />
                  <span className={styles.meta}>
                    <span className={styles.name}>{item.name}</span>
                    <span className={styles.tags}>
                      <span className={`badge ${item.marketable ? 'badgeAccent' : ''}`}>
                        {item.marketable ? t('search.marketable') : t('search.notMarketable')}
                      </span>
                    </span>
                  </span>
                  <button
                    type="button"
                    className="btn btnIcon"
                    onClick={() => addTarget(item)}
                    disabled={added || atLimit || blocked}
                    aria-label={actionLabel}
                    title={actionLabel}
                  >
                    {added ? <CheckIcon size={16} /> : <PlusIcon size={16} />}
                  </button>
                </li>
              )
            })}
          </ul>
        ) : null}

        {atLimit ? <p className={`hint ${styles.limit}`}>{t('search.limit', { count: maxTargets })}</p> : null}
      </div>
    </section>
  )
}
