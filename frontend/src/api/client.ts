import type {
  ItemDetails,
  ItemSummary,
  MetaResponse,
  PlanModelResponse,
  PlanRequest,
  PlanResponse,
  UnavailableItem,
} from './types'

/** `VITE_API_BASE_URL` may be configured with a trailing slash. */
const BASE_URL = normalizeApiBase(import.meta.env.VITE_API_BASE_URL ?? '')

function normalizeApiBase(base: string): string {
  return base.trim().replace(/\/+$/, '')
}

/**
 * Resolves a URL coming from the API against `VITE_API_BASE_URL`.
 *
 * Round 5: the backend serves icons as `/api/v1/icons/{iconId}.png`, so the
 * frontend has to prepend the configured API origin. Absolute URLs (old
 * backend / xivapi, `data:`) are returned untouched, and a missing value
 * becomes `undefined` so `<img>` renders no broken `src`.
 */
export function resolveApiUrl(
  path: string | null | undefined,
  base: string = BASE_URL,
): string | undefined {
  const value = path?.trim()
  if (!value) {
    return undefined
  }

  // Absolute URL (`https:`, `data:`, …) or protocol-relative (`//cdn`).
  if (/^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith('//')) {
    return value
  }

  const normalizedBase = normalizeApiBase(base)
  if (!normalizedBase) {
    return value
  }

  return `${normalizedBase}${value.startsWith('/') ? '' : '/'}${value}`
}

/** Contract: wait at most 5 s for a `503`, then retry POST once. */
const MAX_RETRY_WAIT_MS = 5_000
const DEFAULT_RETRY_WAIT_MS = 1_000

interface ProblemBody {
  code?: string
  detail?: string
  title?: string
  items?: UnavailableItem[]
  canCraftFallback?: boolean
}

export class ApiError extends Error {
  readonly status: number
  readonly code?: string
  readonly detail?: string
  readonly items?: UnavailableItem[]
  readonly canCraftFallback?: boolean
  /** For `503`: hint from `Retry-After`, in whole seconds. */
  readonly retryAfterSec?: number

  constructor(
    status: number,
    message: string,
    code?: string,
    detail?: string,
    items?: UnavailableItem[],
    canCraftFallback?: boolean,
    retryAfterSec?: number,
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.detail = detail
    this.items = items
    this.canCraftFallback = canCraftFallback
    this.retryAfterSec = retryAfterSec
  }
}

/**
 * Parses `Retry-After` in both forms allowed by RFC 9110: delay in seconds or
 * an HTTP date. Exported for tests.
 */
export function parseRetryAfterMs(value: string | null, now = Date.now()): number | null {
  if (!value) {
    return null
  }
  const trimmed = value.trim()
  if (!trimmed) {
    return null
  }

  const seconds = Number(trimmed)
  if (Number.isFinite(seconds)) {
    return Math.max(0, seconds * 1_000)
  }

  const date = Date.parse(trimmed)
  if (!Number.isNaN(date)) {
    return Math.max(0, date - now)
  }

  return null
}

function retryAfterSeconds(ms: number): number {
  return Math.max(1, Math.ceil(ms / 1_000))
}

function sleep(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new ApiError(0, 'network'))
      return
    }

    function onAbort() {
      clearTimeout(timer)
      reject(new ApiError(0, 'network'))
    }

    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

async function fetchOnce(path: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(resolveApiUrl(path) ?? path, init)
  } catch (error) {
    if (init?.signal?.aborted) {
      throw error
    }
    throw new ApiError(0, 'network')
  }
}

async function toApiError(response: Response): Promise<ApiError> {
  let problem: ProblemBody | null = null
  try {
    problem = (await response.json()) as ProblemBody
  } catch {
    problem = null
  }

  const retryMs =
    response.status === 503
      ? (parseRetryAfterMs(response.headers.get('Retry-After')) ?? DEFAULT_RETRY_WAIT_MS)
      : null

  return new ApiError(
    response.status,
    problem?.title ?? response.statusText,
    problem?.code,
    problem?.detail,
    problem?.items,
    problem?.canCraftFallback,
    retryMs === null ? undefined : retryAfterSeconds(retryMs),
  )
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const canRetry = init?.method === 'POST'
  let response = await fetchOnce(path, init)

  if (canRetry && response.status === 503) {
    // A plan calculation is safe to repeat; meanwhile the store keeps the
    // spinner visible because the request is still in flight.
    const retryMs = parseRetryAfterMs(response.headers.get('Retry-After')) ?? DEFAULT_RETRY_WAIT_MS
    await sleep(Math.min(retryMs, MAX_RETRY_WAIT_MS), init?.signal)
    response = await fetchOnce(path, init)
  }

  if (!response.ok) {
    throw await toApiError(response)
  }

  return (await response.json()) as T
}

export function fetchMeta(signal?: AbortSignal): Promise<MetaResponse> {
  return request<MetaResponse>('/api/v1/meta', { signal })
}

export function searchItems(query: string, signal?: AbortSignal): Promise<ItemSummary[]> {
  const params = new URLSearchParams({ q: query, limit: '20' })
  return request<ItemSummary[]>(`/api/v1/items?${params.toString()}`, { signal })
}

export function fetchItem(itemId: number, signal?: AbortSignal): Promise<ItemDetails> {
  return request<ItemDetails>(`/api/v1/items/${itemId}`, { signal })
}

export function fetchPlans(body: PlanRequest, signal?: AbortSignal): Promise<PlanResponse> {
  return request<PlanResponse>('/api/v1/plans', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
}

export function fetchPlanModel(
  body: PlanRequest,
  signal?: AbortSignal,
): Promise<PlanModelResponse> {
  return request<PlanModelResponse>('/api/v1/plans/model', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
}
