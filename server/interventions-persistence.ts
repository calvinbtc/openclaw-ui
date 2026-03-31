import fs from 'fs'
import path from 'path'

export type InterventionStatus = 'pending_review' | 'approved' | 'rejected' | 'on_hold'

export interface SessionInterventionRecord {
  sessionKey: string
  status: InterventionStatus
  note: string
  updatedAt: number
  noteSyncedAt?: number
  followupSessionKey?: string
  followupAgentId?: string
  followupCreatedAt?: number
}

interface InterventionsFile {
  version: 1
  updatedAt: number
  records: Record<string, SessionInterventionRecord>
}

const VALID_STATUS = new Set<InterventionStatus>(['pending_review', 'approved', 'rejected', 'on_hold'])

function interventionsFilePath(): string {
  if (process.env.PANEL_INTERVENTIONS_PATH?.trim()) {
    return path.resolve(process.env.PANEL_INTERVENTIONS_PATH.trim())
  }
  const base = process.env.PANEL_DATA_DIR?.trim() || '.openclaw-panel'
  return path.join(process.cwd(), base, 'interventions.json')
}

function emptyFile(): InterventionsFile {
  return { version: 1, updatedAt: 0, records: {} }
}

export function readInterventionsFile(): InterventionsFile {
  const p = interventionsFilePath()
  if (!fs.existsSync(p)) return emptyFile()
  try {
    const raw = JSON.parse(fs.readFileSync(p, 'utf8')) as unknown
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return emptyFile()
    const o = raw as Record<string, unknown>
    const records: Record<string, SessionInterventionRecord> = {}
    const recObj = o.records
    if (recObj && typeof recObj === 'object' && !Array.isArray(recObj)) {
      for (const [k, v] of Object.entries(recObj)) {
        const row = normalizeRecord(k, v)
        if (row) records[k] = row
      }
    }
    return {
      version: 1,
      updatedAt: typeof o.updatedAt === 'number' && Number.isFinite(o.updatedAt) ? o.updatedAt : 0,
      records,
    }
  } catch {
    return emptyFile()
  }
}

function normalizeRecord(key: string, v: unknown): SessionInterventionRecord | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  const o = v as Record<string, unknown>
  const status = typeof o.status === 'string' && VALID_STATUS.has(o.status as InterventionStatus) ? (o.status as InterventionStatus) : null
  if (!status) return null
  const note = typeof o.note === 'string' ? o.note : ''
  const updatedAt = typeof o.updatedAt === 'number' && Number.isFinite(o.updatedAt) ? o.updatedAt : Date.now()
  const sessionKey = typeof o.sessionKey === 'string' && o.sessionKey.trim() ? o.sessionKey.trim() : key
  return {
    sessionKey,
    status,
    note,
    updatedAt,
    noteSyncedAt: typeof o.noteSyncedAt === 'number' ? o.noteSyncedAt : undefined,
    followupSessionKey: typeof o.followupSessionKey === 'string' ? o.followupSessionKey : undefined,
    followupAgentId: typeof o.followupAgentId === 'string' ? o.followupAgentId : undefined,
    followupCreatedAt: typeof o.followupCreatedAt === 'number' ? o.followupCreatedAt : undefined,
  }
}

function writeInterventionsFile(data: InterventionsFile): void {
  const p = interventionsFilePath()
  fs.mkdirSync(path.dirname(p), { recursive: true })
  fs.writeFileSync(p, JSON.stringify({ version: 1, updatedAt: data.updatedAt, records: data.records }, null, 2), 'utf8')
}

export function upsertInterventionFromBody(body: unknown): { record: SessionInterventionRecord; updatedAt: number } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new Error('请求体必须为 JSON 对象')
  }
  const b = body as Record<string, unknown>
  const sessionKey = typeof b.sessionKey === 'string' ? b.sessionKey.trim() : ''
  if (!sessionKey) throw new Error('sessionKey 必填')

  const file = readInterventionsFile()
  const prev = file.records[sessionKey]

  const statusRaw = b.status
  const status =
    typeof statusRaw === 'string' && VALID_STATUS.has(statusRaw as InterventionStatus)
      ? (statusRaw as InterventionStatus)
      : prev?.status ?? 'pending_review'

  const note = typeof b.note === 'string' ? b.note : prev?.note ?? ''
  const now = Date.now()

  const record: SessionInterventionRecord = {
    sessionKey,
    status,
    note,
    updatedAt: now,
    noteSyncedAt: typeof b.noteSyncedAt === 'number' ? b.noteSyncedAt : prev?.noteSyncedAt,
    followupSessionKey:
      typeof b.followupSessionKey === 'string'
        ? b.followupSessionKey
        : prev?.followupSessionKey,
    followupAgentId: typeof b.followupAgentId === 'string' ? b.followupAgentId : prev?.followupAgentId,
    followupCreatedAt:
      typeof b.followupCreatedAt === 'number' ? b.followupCreatedAt : prev?.followupCreatedAt,
  }

  file.records[sessionKey] = record
  file.updatedAt = now
  writeInterventionsFile(file)
  return { record, updatedAt: file.updatedAt }
}

export function deleteInterventionRecord(sessionKey: string): boolean {
  const key = sessionKey.trim()
  if (!key) return false
  const file = readInterventionsFile()
  if (!file.records[key]) return false
  delete file.records[key]
  file.updatedAt = Date.now()
  writeInterventionsFile(file)
  return true
}

export function getInterventionsPersistencePath(): string {
  return interventionsFilePath()
}
