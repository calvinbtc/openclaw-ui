/**
 * 在 /api/usage/cost 归一化结果上做一次轻量服务端检测，用于审计日志与 WS 推送。
 * 与前端 Usage 页「异常波动」口径接近：最近一日相对前序均值抬升、以及单日成本阈值。
 */

export interface DailyCostLike {
  date: string
  totalCost: number
  totalTokens: number
}

export interface UsageAuditSignal {
  level: 'warning' | 'danger'
  title: string
  detail: string
  code: string
}

const emittedKeys = new Set<string>()

function shouldEmitOnce(key: string): boolean {
  if (emittedKeys.has(key)) return false
  emittedKeys.add(key)
  if (emittedKeys.size > 400) emittedKeys.clear()
  return true
}

function parseUsdEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim()
  if (!raw) return fallback
  const n = Number(raw)
  return Number.isFinite(n) && n > 0 ? n : fallback
}

export function collectUsageAuditSignals(daily: DailyCostLike[]): UsageAuditSignal[] {
  const warnUsd = parseUsdEnv('PANEL_USAGE_DAILY_COST_ALERT_USD', 50)
  const dangerUsd = parseUsdEnv('PANEL_USAGE_DAILY_COST_ALERT_DANGER_USD', 200)

  const sorted = [...daily]
    .filter((d) => d.date && typeof d.date === 'string')
    .sort((a, b) => a.date.localeCompare(b.date))
  if (sorted.length < 2) return []

  const last = sorted[sorted.length - 1]!
  const prev = sorted.slice(0, -1)
  const out: UsageAuditSignal[] = []

  if (last.totalCost >= dangerUsd) {
    const key = `usage.cost.high_danger:${last.date}`
    if (shouldEmitOnce(key)) {
      out.push({
        level: 'danger',
        title: '单日成本超过高危阈值',
        detail: `${last.date} 当日成本约 $${last.totalCost.toFixed(2)}，已超过环境阈值 $${dangerUsd.toFixed(2)}（PANEL_USAGE_DAILY_COST_ALERT_DANGER_USD）`,
        code: 'usage.cost.high_danger',
      })
    }
  } else if (last.totalCost >= warnUsd) {
    const key = `usage.cost.high_warn:${last.date}`
    if (shouldEmitOnce(key)) {
      out.push({
        level: 'warning',
        title: '单日成本超过提醒阈值',
        detail: `${last.date} 当日成本约 $${last.totalCost.toFixed(2)}，已超过环境阈值 $${warnUsd.toFixed(2)}（PANEL_USAGE_DAILY_COST_ALERT_USD）`,
        code: 'usage.cost.high_warn',
      })
    }
  }

  if (prev.length >= 3) {
    const prevCostAvg = prev.reduce((s, d) => s + d.totalCost, 0) / prev.length
    if (prevCostAvg > 0 && last.totalCost >= prevCostAvg * 2) {
      const key = `usage.cost.spike:${last.date}`
      if (shouldEmitOnce(key)) {
        out.push({
          level: last.totalCost >= prevCostAvg * 3 ? 'danger' : 'warning',
          title: '用量成本异常抬升',
          detail: `${last.date} 费用约 $${last.totalCost.toFixed(2)}，约为前序日均 $${prevCostAvg.toFixed(4)} 的 ${(last.totalCost / prevCostAvg).toFixed(1)} 倍`,
          code: 'usage.cost.spike',
        })
      }
    }

    const prevTokAvg =
      prev.reduce((s, d) => s + (Number.isFinite(d.totalTokens) ? d.totalTokens : 0), 0) / prev.length
    const lastTok = Number.isFinite(last.totalTokens) ? last.totalTokens : 0
    if (prevTokAvg > 0 && lastTok >= prevTokAvg * 2) {
      const key = `usage.token.spike:${last.date}`
      if (shouldEmitOnce(key)) {
        out.push({
          level: 'warning',
          title: 'Token 用量异常抬升',
          detail: `${last.date} Token 约 ${(lastTok / 1000).toFixed(1)}K，约为前序日均 ${(prevTokAvg / 1000).toFixed(1)}K 的 ${(lastTok / prevTokAvg).toFixed(1)} 倍`,
          code: 'usage.token.spike',
        })
      }
    }
  }

  return out
}
