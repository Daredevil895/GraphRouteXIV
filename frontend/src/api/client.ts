import type {
  ItemDetails,
  ItemSummary,
  MetaResponse,
  PlanModelResponse,
  PlanRequest,
  PlanResponse,
  UnavailableItem,
} from './types'

const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? ''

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

  constructor(
    status: number,
    message: string,
    code?: string,
    detail?: string,
    items?: UnavailableItem[],
    canCraftFallback?: boolean,
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.detail = detail
    this.items = items
    this.canCraftFallback = canCraftFallback
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${BASE_URL}${path}`, init)
  } catch {
    throw new ApiError(0, 'network')
  }

  if (!response.ok) {
    let problem: ProblemBody | null = null
    try {
      problem = (await response.json()) as ProblemBody
    } catch {
      problem = null
    }
    throw new ApiError(
      response.status,
      problem?.title ?? response.statusText,
      problem?.code,
      problem?.detail,
      problem?.items,
      problem?.canCraftFallback,
    )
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
