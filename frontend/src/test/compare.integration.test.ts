/// <reference types="node" />
// @vitest-environment node
import { describe, expect, it } from 'vitest'

import type {
  MetaResponse,
  PlanModelResponse,
  PlanOption,
  PlanRequest,
  PlanResponse,
} from '../api/types'
import { DEFAULT_TIME_LIMIT_SEC, defaultBudgetMs } from '../solver/budget'
import { resolveLimits } from '../solver/limits'
import { solvePareto } from '../solver/solve'

/**
 * Dev-only comparison against the server-side CP-SAT planner.
 * Enable with: npm run compare (requires the backend on :8080).
 */
const enabled = process.env.FFXIV_COMPARE === '1'
const API = process.env.FFXIV_API ?? 'http://localhost:8080'

async function get<T>(path: string): Promise<T> {
  const response = await fetch(`${API}${path}`)
  if (!response.ok) {
    throw new Error(`${path} -> ${response.status} ${await response.text()}`)
  }
  return (await response.json()) as T
}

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
    // Round 3: the default budget must cover all K = 0..20 on a small model.
    name: 'walnut x3, maxMoves 20',
    request: {
      homeWorldId: 39,
      targets: [{ itemId: 5371, quantity: 3 }],
      maxMoves: 20,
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
  {
    // Heavy case from the round-1 audit: 4 targets across several worlds.
    name: 'heavy: 4 targets, maxMoves 8',
    request: {
      homeWorldId: 39,
      targets: [
        { itemId: 5371, quantity: 99 },
        { itemId: 42870, quantity: 5 },
        { itemId: 5388, quantity: 99 },
        { itemId: 35568, quantity: 10 },
      ],
      maxMoves: 8,
      includeVendors: true,
    },
  },
]

interface ComparePoint {
  moves: number
  totalCost: number
  provenOptimal: boolean
}

function normalized(plans: PlanOption[]): ComparePoint[] {
  return plans
    .map((plan) => ({
      moves: plan.moves,
      totalCost: plan.totalCost,
      provenOptimal: plan.provenOptimal === true,
    }))
    .sort((left, right) => left.moves - right.moves || left.totalCost - right.totalCost)
}

function formatSet(points: ComparePoint[]): string {
  return points
    .map((point) => `${point.moves}:${point.totalCost}${point.provenOptimal ? '*' : '?'}`)
    .join(', ')
}

/**
 * Both sides are time-limited (0.5 s per K) and may return FEASIBLE/timelimit
 * plans, so the full Pareto sets are not expected to be equal. Check invariants:
 * - the client minimum is not worse than the server minimum (+1 gil);
 * - client points are non-dominated (cost strictly falls as moves grow);
 * - points proven optimal by both sides agree within 1 gil.
 */
function expectEquivalentPareto(
  name: string,
  clientPlans: PlanOption[],
  serverPlans: PlanOption[],
): void {
  const client = normalized(clientPlans)
  const server = normalized(serverPlans)
  const diagnostic = `${name}\nclient=[${formatSet(client)}]\nserver=[${formatSet(server)}]`

  expect(client.length, `client returned no plans\n${diagnostic}`).toBeGreaterThan(0)
  expect(server.length, `server returned no plans\n${diagnostic}`).toBeGreaterThan(0)

  const clientMin = Math.min(...client.map((point) => point.totalCost))
  const serverMin = Math.min(...server.map((point) => point.totalCost))
  expect(
    clientMin,
    `client min ${clientMin} is worse than server min ${serverMin} by more than 1 gil\n${diagnostic}`,
  ).toBeLessThanOrEqual(serverMin + 1)

  for (let index = 1; index < client.length; index += 1) {
    expect(
      client[index].moves,
      `client moves are not strictly increasing\n${diagnostic}`,
    ).toBeGreaterThan(client[index - 1].moves)
    expect(
      client[index].totalCost,
      `client point is dominated: cost must strictly fall as moves grow\n${diagnostic}`,
    ).toBeLessThan(client[index - 1].totalCost)
  }

  const clientByMoves = new Map(client.map((point) => [point.moves, point]))
  for (const serverPoint of server) {
    if (!serverPoint.provenOptimal) {
      continue
    }
    const clientPoint = clientByMoves.get(serverPoint.moves)
    if (!clientPoint?.provenOptimal) {
      continue
    }
    expect(
      Math.abs(clientPoint.totalCost - serverPoint.totalCost),
      `proven-optimal costs differ at ${serverPoint.moves} moves: client=${clientPoint.totalCost} server=${serverPoint.totalCost}\n${diagnostic}`,
    ).toBeLessThanOrEqual(1)
  }
}

describe.skipIf(!enabled)('client MILP vs server CP-SAT', () => {
  for (const testCase of cases) {
    it(
      testCase.name,
      async () => {
        const [meta, model, server] = await Promise.all([
          get<MetaResponse>('/api/v1/meta'),
          post<PlanModelResponse>('/api/v1/plans/model', testCase.request),
          post<PlanResponse>('/api/v1/plans', testCase.request),
        ])

        const maxMoves = testCase.request.maxMoves ?? 8
        const outcome = await solvePareto(model, {
          maxMoves,
          timeLimitSec: DEFAULT_TIME_LIMIT_SEC,
          budgetMs: defaultBudgetMs(maxMoves),
          // Diagnostics use the same limits/route coefficients as the app.
          limits: resolveLimits(meta.limits, meta.routeCost),
        })

        expectEquivalentPareto(testCase.name, outcome.plans, server.plans)
      },
      120_000,
    )
  }
})
