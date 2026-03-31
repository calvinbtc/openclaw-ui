/**
 * 面板审计 scope 的中文展示（与 server/panel-audit.ts `PanelAuditScope` 对齐）
 */
export const PANEL_AUDIT_SCOPE_LABEL_ZH: Record<string, string> = {
  usage: '用量',
  persona: '人设',
  config: '配置',
  session: '会话',
  control: '控制',
  policy: '策略',
  agent: 'Agent',
  skills: '技能',
  cron: '定时任务',
  panel: '面板',
  rpc: 'RPC',
  intervention: '人工介入',
}

/** 与 server `PanelAuditScope` 声明顺序一致，供下拉筛选等稳定排序 */
export const PANEL_AUDIT_SCOPE_ORDER: string[] = [
  'usage',
  'persona',
  'config',
  'session',
  'control',
  'policy',
  'agent',
  'skills',
  'cron',
  'panel',
  'rpc',
  'intervention',
]

export function panelAuditScopeLabelZh(scope: string): string {
  return PANEL_AUDIT_SCOPE_LABEL_ZH[scope] ?? scope
}

export function truncatePanelAuditOneLine(s: string, max: number): string {
  const t = s.trim()
  if (t.length <= max) return t
  return `${t.slice(0, max - 1)}…`
}
