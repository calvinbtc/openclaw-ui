import { loadLocalDraft, saveLocalDraft } from '@/lib/local-draft'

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

export interface ReviewActivityItem {
  id: string
  sessionKey: string
  title: string
  changedAt: number
  kind: 'status' | 'sync' | 'followup'
  summary: string
  followupSessionKey?: string
}

export interface InterventionSuggestion {
  status: InterventionStatus
  reason: string
}

export interface InterventionSessionLike {
  key: string
  displayName?: string
  label?: string
  status?: string
  endedAt?: number
  totalTokens?: number
  runtimeMs?: number
}

export type InterventionFollowupPatch = Pick<
  SessionInterventionRecord,
  'followupSessionKey' | 'followupAgentId' | 'followupCreatedAt'
>

export const TASKBOARD_INTERVENTION_DRAFT_KEY = 'openclaw-ui-taskboard-interventions'

export function loadInterventionDraft() {
  return loadLocalDraft<Record<string, SessionInterventionRecord>>(TASKBOARD_INTERVENTION_DRAFT_KEY) ?? {}
}

export function saveInterventionDraftMap(value: Record<string, SessionInterventionRecord>) {
  saveLocalDraft(TASKBOARD_INTERVENTION_DRAFT_KEY, value)
}

export function interventionStatusLabel(status: InterventionStatus): string {
  switch (status) {
    case 'approved':
      return '已批准'
    case 'rejected':
      return '已拒绝'
    case 'on_hold':
      return '已挂起'
    default:
      return '待审批'
  }
}

export function interventionStatusStyle(status: InterventionStatus): string {
  switch (status) {
    case 'approved':
      return 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25'
    case 'rejected':
      return 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/25'
    case 'on_hold':
      return 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/25'
    default:
      return 'bg-violet-500/10 text-violet-700 dark:text-violet-300 border-violet-500/25'
  }
}

export function interventionLatestTs(record: SessionInterventionRecord): number {
  return Math.max(record.updatedAt ?? 0, record.noteSyncedAt ?? 0, record.followupCreatedAt ?? 0)
}

export function buildInterventionRecordCounts(records: SessionInterventionRecord[]) {
  return {
    all: records.length,
    pending: records.filter((item) => item.status === 'pending_review').length,
    onHold: records.filter((item) => item.status === 'on_hold').length,
    approved: records.filter((item) => item.status === 'approved').length,
    rejected: records.filter((item) => item.status === 'rejected').length,
    followup: records.filter((item) => Boolean(item.followupSessionKey)).length,
  }
}

export function buildInterventionActivityItems(
  records: SessionInterventionRecord[],
  titleByKey: Map<string, string>,
): ReviewActivityItem[] {
  const items: ReviewActivityItem[] = []
  for (const record of records) {
    const title = titleByKey.get(record.sessionKey) ?? record.sessionKey
    items.push({
      id: `${record.sessionKey}:status:${record.updatedAt}`,
      sessionKey: record.sessionKey,
      title,
      changedAt: record.updatedAt,
      kind: 'status',
      summary: `人工状态更新为「${interventionStatusLabel(record.status)}」`,
    })
    if (record.noteSyncedAt) {
      items.push({
        id: `${record.sessionKey}:sync:${record.noteSyncedAt}`,
        sessionKey: record.sessionKey,
        title,
        changedAt: record.noteSyncedAt,
        kind: 'sync',
        summary: '已将人工结论写回原会话',
      })
    }
    if (record.followupCreatedAt && record.followupSessionKey) {
      items.push({
        id: `${record.sessionKey}:followup:${record.followupCreatedAt}`,
        sessionKey: record.sessionKey,
        title,
        changedAt: record.followupCreatedAt,
        kind: 'followup',
        summary: `已创建续办任务 ${record.followupSessionKey}`,
        followupSessionKey: record.followupSessionKey,
      })
    }
  }
  return items.sort((a, b) => b.changedAt - a.changedAt)
}

export function inferInterventionSuggestion(
  session: InterventionSessionLike,
  options: { isMainSession: boolean },
): InterventionSuggestion | null {
  const status = (session.status ?? '').toLowerCase()
  if (status === 'error') {
    return {
      status: 'pending_review',
      reason: '会话进入错误状态，建议人工确认是否需要重试、改派或终止。',
    }
  }
  if (status === 'running' && typeof session.runtimeMs === 'number' && session.runtimeMs >= 30 * 60 * 1000) {
    return {
      status: 'on_hold',
      reason: '会话运行时间已超过 30 分钟，建议人工检查是否阻塞或需要拆分任务。',
    }
  }
  if (
    (status === '' || status === 'idle') &&
    options.isMainSession &&
    session.endedAt == null &&
    typeof session.totalTokens === 'number' &&
    session.totalTokens > 0
  ) {
    return {
      status: 'pending_review',
      reason: '主会话已有执行痕迹但当前停留在待处理，可人工确认是否继续推进。',
    }
  }
  return null
}

export function buildInterventionAuditMessage(status: InterventionStatus, note: string): string {
  const lines = [
    '[人工介入记录]',
    `结论：${interventionStatusLabel(status)}`,
    `时间：${new Date().toLocaleString('zh-CN')}`,
  ]
  if (note.trim()) {
    lines.push('', '说明：', note.trim())
  }
  return lines.join('\n')
}

export function buildInterventionFollowupMessage(params: {
  sourceSession: InterventionSessionLike
  status: InterventionStatus
  note: string
}): string {
  const { sourceSession, status, note } = params
  const title = sourceSession.displayName || sourceSession.label || sourceSession.key
  const lines = [
    '任务标题：人工介入后的续办任务',
    '',
    '[来源会话]',
    `会话：${title}`,
    `会话键：${sourceSession.key}`,
    `当前状态：${sourceSession.status ?? 'unknown'}`,
    `人工结论：${interventionStatusLabel(status)}`,
  ]
  if (note.trim()) {
    lines.push('', '[人工备注]', note.trim())
  }
  lines.push('', '[续办要求]', '请基于上述会话上下文继续处理，并优先解决当前人工标记指出的问题。')
  return lines.join('\n')
}
