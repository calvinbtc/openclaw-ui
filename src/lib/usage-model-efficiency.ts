import type { UsageSession } from './usage-types'

export interface ModelLatencyAgg {
  avgLatencyMs: number
}

/** 按会话内该模型 Token 占比，将会话级 avgMs 加权到各模型（近似归因）。 */
export function aggregateModelLatencyBySessions(
  sessions: UsageSession[],
): Map<string, ModelLatencyAgg> {
  const map = new Map<string, { sum: number; w: number }>()
  for (const s of sessions) {
    const avgMs = s.usage?.latency?.avgMs
    if (avgMs == null || !Number.isFinite(avgMs) || avgMs <= 0) continue
    const models = s.usage?.modelUsage ?? []
    if (models.length === 0) {
      const tok = s.usage?.totalTokens ?? 0
      const id = `${s.modelProvider ?? 'unknown'}:${s.model ?? 'unknown'}`
      const w = tok > 0 ? tok : 1
      const cur = map.get(id) ?? { sum: 0, w: 0 }
      cur.sum += avgMs * w
      cur.w += w
      map.set(id, cur)
      continue
    }
    for (const m of models) {
      const tok = m.totals?.totalTokens ?? 0
      if (tok <= 0) continue
      const id = `${m.provider}:${m.model}`
      const cur = map.get(id) ?? { sum: 0, w: 0 }
      cur.sum += avgMs * tok
      cur.w += tok
      map.set(id, cur)
    }
  }
  const out = new Map<string, ModelLatencyAgg>()
  for (const [id, v] of map) {
    if (v.w > 0) out.set(id, { avgLatencyMs: v.sum / v.w })
  }
  return out
}

export interface AgentSpendRow {
  agentId: string
  cost: number
  tokens: number
  sessions: number
}

export function aggregateAgentSpend(sessions: UsageSession[]): AgentSpendRow[] {
  const map = new Map<string, { cost: number; tokens: number; sessions: number }>()
  for (const s of sessions) {
    const id = s.agentId?.trim() || 'unknown'
    const c = s.usage?.totalCost ?? 0
    const t = s.usage?.totalTokens ?? 0
    const cur = map.get(id) ?? { cost: 0, tokens: 0, sessions: 0 }
    cur.cost += c
    cur.tokens += t
    cur.sessions += 1
    map.set(id, cur)
  }
  return [...map.entries()]
    .map(([agentId, v]) => ({ agentId, ...v }))
    .sort((a, b) => b.cost - a.cost)
}

export interface CostAnomalyItem {
  name: string
  costPer1kTokens: number
  medianRatio: number
}

const MIN_TOKENS_FOR_ANOMALY = 500
const ANOMALY_RATIO = 2.5

/** 基于千 Token 成本的中位数，标出明显高于中位数的模型（启发式）。 */
export function detectCostAnomalies(
  rows: Array<{ name: string; costPer1kTokens: number; tokens: number; cost: number }>,
): CostAnomalyItem[] {
  const eligible = rows.filter(
    (r) =>
      r.tokens >= MIN_TOKENS_FOR_ANOMALY &&
      r.cost > 0 &&
      Number.isFinite(r.costPer1kTokens) &&
      r.costPer1kTokens > 0,
  )
  if (eligible.length < 3) return []
  const sorted = [...eligible].sort((a, b) => a.costPer1kTokens - b.costPer1kTokens)
  const mid = Math.floor(sorted.length / 2)
  const median =
    sorted.length % 2 === 1
      ? sorted[mid]!.costPer1kTokens
      : (sorted[mid - 1]!.costPer1kTokens + sorted[mid]!.costPer1kTokens) / 2
  if (!Number.isFinite(median) || median <= 0) return []
  const out: CostAnomalyItem[] = []
  for (const r of eligible) {
    if (r.costPer1kTokens >= median * ANOMALY_RATIO) {
      out.push({
        name: r.name,
        costPer1kTokens: r.costPer1kTokens,
        medianRatio: r.costPer1kTokens / median,
      })
    }
  }
  return out.sort((a, b) => b.medianRatio - a.medianRatio)
}
