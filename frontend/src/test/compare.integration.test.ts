/// <reference types="node" />
// @vitest-environment node
import { describe, expect, it } from 'vitest'

import type { PlanModelResponse, PlanRequest, PlanResponse } from '../api/types'
import { solvePareto } from '../solver/solve'

/**
 * Dev-only comparison against the server-side CP-SAT planner.
 * Enable with: npm run compare (requires the backend on :8080).
 */
const enabled = process.env.FFXIV_COMPARE === '1'
const API = process.env.FFXIV_API ?? 'http://localhost:8080'

async function post<T>(path: string, body: PlanRequest): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!response.ok) {
    throw new Error(`${path} -> ${response.status} ${await response.text()}`)
  }
  return (await response.json()) as T
}

const cases: Array<{ name: string; request: PlanRequest }> = [
  {
    name: 'walnut x3',
    request: {
      homeWorldId: 39,
      targets: [{ itemId: 5371, quantity: 3 }],
      maxMoves: 4,
      includeVendors: true,
    },
  },
  {
    name: 'broadsword x1',
    request: {
      homeWorldId: 39,
      targets: [{ itemId: 42870, quantity: 1 }],
      maxMoves: 8,
      includeVendors: true,
    },
  },
  {
    name: 'broadsword x1, craft only',
    request: {
      homeWorldId: 39,
      targets: [{ itemId: 42870, quantity: 1 }],
      maxMoves: 8,
      includeVendors: true,
      locks: { '42870': 'CRAFT' },
    },
  },
  {
    name: 'walnut + log',
    request: {
      homeWorldId: 39,
      targets: [
        { itemId: 5371, quantity: 3 },
        { itemId: 5388, quantity: 10 },
      ],
      maxMoves: 8,
      includeVendors: true,
    },
  },
  {
    name: 'walnut x3 HQ',
    request: {
      homeWorldId: 39,
      targets: [{ itemId: 5371, quantity: 3, quality: 'HQ' }],
      maxMoves: 4,
      includeVendors: true,
    },
  },
  {
    name: 'broadsword x1, target only',
    request: {
      homeWorldId: 39,
      targets: [{ itemId: 42870, quantity: 1 }],
      maxMoves: 8,
      includeVendors: true,
      craftStrategy: 'TARGET_ONLY',
    },
  },
  {
    name: 'broadsword x1, craft + HQ ingot',
    request: {
      homeWorldId: 39,
      targets: [{ itemId: 42870, quantity: 1 }],
      maxMoves: 8,
      includeVendors: true,
      locks: { '42870': 'CRAFT' },
      qualityOverrides: { 44147: 'HQ' },
    },
  },
  {
    name: 'broadsword x1, craft + HQ intermediate',
    request: {
      homeWorldId: 39,
      targets: [{ itemId: 42870, quantity: 1 }],
      maxMoves: 8,
      includeVendors: true,
      locks: { '42870': 'CRAFT' },
      qualityOverrides: { 44001: 'HQ' },
    },
  },
  {
    name: 'broadsword x1, full tree',
    request: {
      homeWorldId: 39,
      targets: [{ itemId: 42870, quantity: 1 }],
      maxMoves: 8,
      includeVendors: true,
      craftStrategy: 'FULL_TREE',
    },
  },
]

describe.skipIf(!enabled)('client MILP vs server CP-SAT', () => {
  for (const testCase of cases) {
    it(
      testCase.name,
      async () => {
        const [model, server] = await Promise.all([
          post<PlanModelResponse>('/api/v1/plans/model', testCase.request),
          post<PlanResponse>('/api/v1/plans', testCase.request),
        ])

        const outcome = await solvePareto(model, {
          maxMoves: testCase.request.maxMoves ?? 8,
          timeLimitSec: 0.4,
          budgetMs: 10_000,
        })

        expect(outcome.plans.length).toBeGreaterThan(0)
        expect(server.plans.length).toBeGreaterThan(0)

        const clientMin = Math.min(...outcome.plans.map((plan) => plan.totalCost))
        const serverMin = Math.min(...server.plans.map((plan) => plan.totalCost))

        expect(
          Math.abs(clientMin - serverMin),
          `client=${clientMin} server=${serverMin}`,
        ).toBeLessThanOrEqual(1)
      },
      60_000,
    )
  }
})
