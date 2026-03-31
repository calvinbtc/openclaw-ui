/** 面板审计作用域（与 WS `panel.audit` payload.scope 一致；落库为同一字符串） */
export type PanelAuditScope =
  | 'usage'
  | 'persona'
  | 'config'
  | 'session'
  | 'control'
  | 'policy'
  | 'agent'
  | 'skills'
  | 'cron'
  | 'panel'
  | 'rpc'
  | 'intervention'

export type PanelAuditLevel = 'info' | 'warning' | 'danger'

export function logPanelAudit(
  scope: PanelAuditScope,
  level: PanelAuditLevel,
  title: string,
  detail: string,
  meta?: Record<string, unknown>,
): void {
  const prefix = `[panel-audit] ${level.toUpperCase()} [${scope}] ${title} — ${detail}`
  if (meta && Object.keys(meta).length > 0) {
    console.log(prefix, meta)
  } else {
    console.log(prefix)
  }
}
