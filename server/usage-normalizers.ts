type StringLike = string | string[] | undefined

function firstString(value: StringLike): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed || null
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const trimmed = item.trim()
      if (trimmed) return trimmed
    }
  }
  return null
}

function asObject(value: unknown): Record<string, unknown> | null {
  return value != null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function asTimestamp(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const fromNumber = Number(value)
    if (Number.isFinite(fromNumber) && fromNumber > 0) return fromNumber
    const parsed = Date.parse(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return Date.now()
}

function normalizeRangeMeta(query: Record<string, unknown>) {
  return {
    key: firstString(query.key as StringLike),
    startDate: firstString(query.startDate as StringLike),
    endDate: firstString(query.endDate as StringLike),
    days: (() => {
      const raw = firstString(query.days as StringLike)
      if (!raw) return null
      const parsed = Number(raw)
      return Number.isFinite(parsed) ? parsed : null
    })(),
    window: firstString((query.window ?? query.range ?? query.preset) as StringLike),
    limit: (() => {
      const raw = firstString(query.limit as StringLike)
      if (!raw) return null
      const parsed = Number(raw)
      return Number.isFinite(parsed) ? parsed : null
    })(),
  }
}

function normalizeTotals(value: unknown) {
  const data = asObject(value) ?? {}
  return {
    input: asNumber(data.input),
    output: asNumber(data.output),
    cacheRead: asNumber(data.cacheRead),
    cacheWrite: asNumber(data.cacheWrite),
    totalTokens: asNumber(data.totalTokens),
    totalCost: asNumber(data.totalCost),
    inputCost: asNumber(data.inputCost),
    outputCost: asNumber(data.outputCost),
    cacheReadCost: asNumber(data.cacheReadCost),
    cacheWriteCost: asNumber(data.cacheWriteCost),
    missingCostEntries: asNumber(data.missingCostEntries),
  }
}

function normalizeModelUsageRow(value: unknown) {
  const data = asObject(value) ?? {}
  return {
    provider: asString(data.provider) ?? 'unknown',
    model: asString(data.model) ?? 'unknown',
    count: asNumber(data.count),
    totals: normalizeTotals(data.totals),
  }
}

function normalizeSessionUsage(value: unknown) {
  const data = asObject(value) ?? {}
  return {
    totalTokens: asNumber(data.totalTokens),
    totalCost: asNumber(data.totalCost),
    input: asNumber(data.input),
    output: asNumber(data.output),
    cacheRead: asNumber(data.cacheRead),
    cacheWrite: asNumber(data.cacheWrite),
    dailyBreakdown: asArray(data.dailyBreakdown).map((item) => {
      const row = asObject(item) ?? {}
      return {
        date: asString(row.date) ?? '',
        tokens: asNumber(row.tokens),
        cost: asNumber(row.cost),
        input: asNumber(row.input),
        output: asNumber(row.output),
        cacheRead: asNumber(row.cacheRead),
        cacheWrite: asNumber(row.cacheWrite),
      }
    }),
    dailyModelUsage: asArray(data.dailyModelUsage).map((item) => {
      const row = asObject(item) ?? {}
      return {
        date: asString(row.date) ?? '',
        provider: asString(row.provider) ?? undefined,
        model: asString(row.model) ?? undefined,
        input: asNumber(row.input),
        output: asNumber(row.output),
        cacheRead: asNumber(row.cacheRead),
        cacheWrite: asNumber(row.cacheWrite),
        totalTokens: asNumber(row.totalTokens),
        totalCost: asNumber(row.totalCost),
      }
    }),
    modelUsage: asArray(data.modelUsage).map(normalizeModelUsageRow),
    toolUsage: (() => {
      const usage = asObject(data.toolUsage)
      if (!usage) return undefined
      return {
        totalCalls: asNumber(usage.totalCalls),
        tools: asArray(usage.tools).map((item) => {
          const tool = asObject(item) ?? {}
          return {
            name: asString(tool.name) ?? 'unknown',
            count: asNumber(tool.count),
          }
        }),
      }
    })(),
    latency: (() => {
      const latency = asObject(data.latency)
      if (!latency) return undefined
      return {
        avgMs: asNumber(latency.avgMs),
        p95Ms: asNumber(latency.p95Ms),
      }
    })(),
  }
}

export function normalizeUsagePayload(raw: unknown, query: Record<string, unknown>) {
  const data = asObject(raw) ?? {}
  return {
    updatedAt: asTimestamp(data.updatedAt),
    source: 'normalized-gateway' as const,
    range: normalizeRangeMeta(query),
    startDate: asString(data.startDate),
    endDate: asString(data.endDate),
    sessions: asArray(data.sessions).map((item) => {
      const row = asObject(item) ?? {}
      return {
        key: asString(row.key) ?? '',
        label: asString(row.label) ?? undefined,
        sessionId: asString(row.sessionId) ?? undefined,
        agentId: asString(row.agentId) ?? undefined,
        channel: asString(row.channel) ?? undefined,
        chatType: asString(row.chatType) ?? undefined,
        origin: asString(row.origin) ?? undefined,
        updatedAt: row.updatedAt == null ? null : asTimestamp(row.updatedAt),
        modelProvider: asString(row.modelProvider) ?? undefined,
        model: asString(row.model) ?? undefined,
        usage: normalizeSessionUsage(row.usage),
      }
    }),
    totals: data.totals ? normalizeTotals(data.totals) : undefined,
    aggregates: asObject(data.aggregates),
  }
}

export function normalizeUsageCostPayload(raw: unknown, query: Record<string, unknown>) {
  const data = asObject(raw) ?? {}
  return {
    updatedAt: asTimestamp(data.updatedAt),
    source: 'normalized-gateway' as const,
    range: normalizeRangeMeta(query),
    days: data.days == null ? null : asNumber(data.days),
    daily: asArray(data.daily).map((item) => {
      const row = asObject(item) ?? {}
      return {
        date: asString(row.date) ?? '',
        ...normalizeTotals(row),
      }
    }),
    totals: data.totals ? normalizeTotals(data.totals) : undefined,
  }
}

export function normalizeUsageLogsPayload(raw: unknown, query: Record<string, unknown>) {
  const data = asObject(raw) ?? {}
  return {
    updatedAt: Date.now(),
    source: 'normalized-gateway' as const,
    range: normalizeRangeMeta(query),
    logs: asArray(data.logs).map((item) => {
      const row = asObject(item) ?? {}
      return {
        timestamp: row.timestamp == null ? null : (typeof row.timestamp === 'string' || typeof row.timestamp === 'number' ? row.timestamp : null),
        role: asString(row.role) ?? 'unknown',
        content: typeof row.content === 'string' ? row.content : '',
      }
    }),
  }
}

export function normalizeUsageTimeseriesPayload(raw: unknown, query: Record<string, unknown>) {
  const data = asObject(raw) ?? {}
  return {
    updatedAt: Date.now(),
    source: 'normalized-gateway' as const,
    range: normalizeRangeMeta(query),
    sessionId: asString(data.sessionId),
    points: asArray(data.points).map((item) => {
      const row = asObject(item) ?? {}
      return {
        timestamp: row.timestamp == null ? null : (typeof row.timestamp === 'string' || typeof row.timestamp === 'number' ? row.timestamp : null),
        input: asNumber(row.input),
        output: asNumber(row.output),
        cacheRead: asNumber(row.cacheRead),
        cacheWrite: asNumber(row.cacheWrite),
        totalTokens: asNumber(row.totalTokens),
        cost: asNumber(row.cost),
        cumulativeCost: asNumber(row.cumulativeCost),
        cumulativeTokens: asNumber(row.cumulativeTokens),
      }
    }),
  }
}
