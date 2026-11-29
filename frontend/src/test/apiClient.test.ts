import { afterEach, describe, expect, it, vi } from 'vitest'

import { fetchPlanModel, parseRetryAfterMs } from '../api/client'
import type { PlanRequest } from '../api/types'

const request: PlanRequest = {
  homeWorldId: 39,
  targets: [{ itemId: 5371, quantity: 3 }],
  maxMoves: 4,
  includeVendors: true,
}

function jsonResponse(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

function problemResponse(status: number, headers: Record<string, string> = {}): Response {
  return new Response('{"code":"planner_busy"}', {
    status,
    headers: { 'Content-Type': 'application/problem+json', ...headers },
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('parseRetryAfterMs', () => {
  it('reads delay-seconds', () => {
    expect(parseRetryAfterMs('2')).toBe(2_000)
    expect(parseRetryAfterMs('0')).toBe(0)
  })

  it('reads an HTTP date relative to now', () => {
    const now = Date.parse('2026-11-28T00:00:00Z')
    const date = new Date(now + 3_000).toUTCString()
    expect(parseRetryAfterMs(date, now)).toBe(3_000)
  })

  it('returns null for a missing or broken header', () => {
    expect(parseRetryAfterMs(null)).toBeNull()
    expect(parseRetryAfterMs('soon')).toBeNull()
  })
})

describe('POST retry on 503', () => {
  it('waits for Retry-After and retries a POST once', async () => {
    vi.useFakeTimers()
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(problemResponse(503, { 'Retry-After': '1' }))
      .mockResolvedValueOnce(jsonResponse({ pricesAsOf: '2026-11-28T00:00:00Z', plans: [], warnings: [] }))
    vi.stubGlobal('fetch', fetchMock)

    const pending = fetchPlanModel(request)
    await Promise.resolve()
    await vi.advanceTimersByTimeAsync(1_000)
    const result = await pending

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(result.pricesAsOf).toBe('2026-11-28T00:00:00Z')
  })

  it('caps the wait at 5 s', async () => {
    vi.useFakeTimers()
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(problemResponse(503, { 'Retry-After': '30' }))
      .mockResolvedValueOnce(jsonResponse({ pricesAsOf: 'now', plans: [], warnings: [] }))
    vi.stubGlobal('fetch', fetchMock)

    const pending = fetchPlanModel(request)
    await Promise.resolve()
    await vi.advanceTimersByTimeAsync(4_999)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    await pending
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('reports the server busy after a second 503', async () => {
    vi.useFakeTimers()
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(problemResponse(503, { 'Retry-After': '2' }))
      .mockResolvedValueOnce(problemResponse(503, { 'Retry-After': '2' }))
    vi.stubGlobal('fetch', fetchMock)

    const pending = fetchPlanModel(request)
    const assertion = expect(pending).rejects.toMatchObject({
      status: 503,
      retryAfterSec: 2,
    })
    await Promise.resolve()
    await vi.advanceTimersByTimeAsync(2_000)
    await assertion
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
