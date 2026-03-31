export type UsageSource = 'gateway' | 'snapshot' | 'normalized-gateway'

export interface UsageRangeMeta {
  key: string | null
  startDate: string | null
  endDate: string | null
  days: number | null
  window: string | null
  limit: number | null
}

export interface UsageAggregateTotals {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  totalTokens: number
  totalCost: number
  inputCost?: number
  outputCost?: number
  cacheReadCost?: number
  cacheWriteCost?: number
  missingCostEntries?: number
}

export interface DailyCostRow extends UsageAggregateTotals {
  date: string
}

export interface ModelUsageRow {
  provider: string
  model: string
  count: number
  totals: UsageAggregateTotals
}

export interface DailyBreakdownRow {
  date: string
  tokens?: number
  cost?: number
  input?: number
  output?: number
  cacheRead?: number
  cacheWrite?: number
}

export interface DailyModelUsageRow {
  date: string
  provider?: string
  model?: string
  input?: number
  output?: number
  cacheRead?: number
  cacheWrite?: number
  totalTokens?: number
  totalCost?: number
}

export interface UsageToolItem {
  name: string
  count: number
}

export interface SessionUsage {
  totalTokens: number
  totalCost: number
  input?: number
  output?: number
  cacheRead?: number
  cacheWrite?: number
  dailyBreakdown?: DailyBreakdownRow[]
  dailyModelUsage?: DailyModelUsageRow[]
  modelUsage?: ModelUsageRow[]
  toolUsage?: { totalCalls: number; tools: UsageToolItem[] }
  latency?: { avgMs?: number; p95Ms?: number }
}

export interface UsageSession {
  key: string
  label?: string
  sessionId?: string
  agentId?: string
  channel?: string
  chatType?: string
  origin?: string
  updatedAt?: number | null
  modelProvider?: string
  model?: string
  usage?: SessionUsage
}

export interface UsagePayload {
  updatedAt: number
  source: UsageSource
  range: UsageRangeMeta
  startDate: string | null
  endDate: string | null
  sessions: UsageSession[]
  totals?: UsageAggregateTotals
  aggregates?: Record<string, unknown> | null
}

export interface UsageCostPayload {
  updatedAt: number
  source: UsageSource
  range: UsageRangeMeta
  days: number | null
  daily: DailyCostRow[]
  totals?: UsageAggregateTotals
}

export interface UsageLogEntry {
  timestamp: string | number | null
  sessionKey: string
  sessionId?: string | null
  agentId: string
  provider: string
  model: string
  inputTokens: number
  outputTokens: number
  totalTokens: number
  totalCost: number
  latencyMs: number | null
  eventType: string
  partial: boolean
  source: 'gateway-log' | 'derived-session-summary'
  role?: string
  content?: string
  channel?: string
  label?: string
}

export interface UsageLogsPayload {
  updatedAt: number
  source: UsageSource
  range: UsageRangeMeta
  fallbackMode?: 'gateway-logs' | 'derived-sessions' | 'mixed'
  partialCount?: number
  totalCount?: number
  offset?: number
  limit?: number
  hasMore?: boolean
  totals?: {
    events: number
    totalTokens: number
    totalCost: number
  }
  logs: UsageLogEntry[]
}

export interface UsageTimeseriesPoint {
  timestamp: string | number | null
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  totalTokens: number
  cost: number
  cumulativeCost: number
  cumulativeTokens: number
}

export interface UsageTimeseriesPayload {
  updatedAt: number
  source: UsageSource
  range: UsageRangeMeta
  sessionId: string | null
  points: UsageTimeseriesPoint[]
}
