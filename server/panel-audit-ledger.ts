import fs from 'fs'
import path from 'path'
import type { PanelAuditLevel, PanelAuditScope } from './panel-audit'

/** 落库行 schema v1（可追加字段，勿改 schemaVersion 语义） */
export interface PanelAuditLedgerRowV1 {
  schemaVersion: 1
  ts: number
  source: 'panel-node'
  scope: PanelAuditScope
  level: PanelAuditLevel
  title: string
  detail: string
  code?: string
  extra?: Record<string, unknown>
}

const SENSITIVE_EXTRA_KEYS = new Set([
  'content',
  'raw',
  'token',
  'password',
  'secret',
  'apiKey',
  'api_key',
  'botToken',
  'bot_token',
])

const MAX_STRING = 2048
const MAX_EXTRA_KEYS = 32

export function getAuditLedgerPath(): string {
  const override = process.env.PANEL_AUDIT_LEDGER_PATH?.trim()
  if (override) return path.resolve(override)
  const base = process.env.PANEL_DATA_DIR?.trim() || '.openclaw-panel'
  return path.join(process.cwd(), base, 'audit-log.jsonl')
}

export function sanitizeAuditExtra(extra: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!extra || typeof extra !== 'object') return undefined
  const out: Record<string, unknown> = {}
  let n = 0
  for (const [k, v] of Object.entries(extra)) {
    if (n >= MAX_EXTRA_KEYS) break
    if (SENSITIVE_EXTRA_KEYS.has(k)) {
      out[k] =
        typeof v === 'string'
          ? `[redacted:${v.length}]`
          : v != null && typeof v === 'object'
            ? '[redacted:object]'
            : '[redacted]'
      n++
      continue
    }
    if (typeof v === 'string') {
      out[k] = v.length > MAX_STRING ? `${v.slice(0, MAX_STRING)}…` : v
    } else if (v != null && typeof v === 'object') {
      try {
        const s = JSON.stringify(v)
        out[k] = s.length > MAX_STRING ? `${s.slice(0, MAX_STRING)}…` : JSON.parse(s)
      } catch {
        out[k] = '[unserializable]'
      }
    } else {
      out[k] = v as unknown
    }
    n++
  }
  return Object.keys(out).length > 0 ? out : undefined
}

export function appendPanelAuditLedgerRow(row: PanelAuditLedgerRowV1): void {
  try {
    const p = getAuditLedgerPath()
    fs.mkdirSync(path.dirname(p), { recursive: true })
    fs.appendFileSync(p, `${JSON.stringify(row)}\n`, 'utf8')
  } catch (e) {
    console.error('[panel-audit-ledger] append failed:', e)
  }
}

function readLedgerLinesTail(maxBytes: number): string[] {
  const p = getAuditLedgerPath()
  if (!fs.existsSync(p)) return []
  const stat = fs.statSync(p)
  if (stat.size === 0) return []
  if (stat.size <= maxBytes) {
    return fs.readFileSync(p, 'utf8').split('\n').filter((l) => l.trim())
  }
  const fd = fs.openSync(p, 'r')
  const start = stat.size - maxBytes
  const buf = Buffer.alloc(stat.size - start)
  fs.readSync(fd, buf, 0, buf.length, start)
  fs.closeSync(fd)
  const text = buf.toString('utf8')
  const lines = text.split('\n').filter((l) => l.trim())
  if (lines.length > 0 && !lines[0].trim().startsWith('{')) {
    lines.shift()
  }
  return lines
}

export function readAuditLedger(options: {
  limit?: number
  scope?: string
  level?: PanelAuditLevel
}): PanelAuditLedgerRowV1[] {
  const limit = Math.min(Math.max(1, options.limit ?? 200), 500)
  const lines = readLedgerLinesTail(8 * 1024 * 1024)
  const rows: PanelAuditLedgerRowV1[] = []
  for (let i = lines.length - 1; i >= 0 && rows.length < limit; i--) {
    try {
      const row = JSON.parse(lines[i]) as PanelAuditLedgerRowV1
      if (row.schemaVersion !== 1 || row.source !== 'panel-node') continue
      if (options.scope && row.scope !== options.scope) continue
      if (options.level && row.level !== options.level) continue
      rows.push(row)
    } catch {
      /* skip bad line */
    }
  }
  return rows
}
