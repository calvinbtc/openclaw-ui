import { create } from 'zustand'

export interface PanelAuditEntry {
  id: string
  ts: number
  /** 与后端 panel.audit / 落库 scope 一致（含 config、session、rpc 等） */
  scope: string
  level: 'info' | 'warning' | 'danger'
  title: string
  detail: string
  code?: string
}

interface PanelAuditState {
  entries: PanelAuditEntry[]
  record: (entry: Omit<PanelAuditEntry, 'id'> & { id?: string }) => void
  dismiss: (id: string) => void
}

export const usePanelAuditStore = create<PanelAuditState>((set) => ({
  entries: [],
  record: (entry) =>
    set((s) => ({
      entries: [
        {
          id: entry.id ?? `audit-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
          ts: entry.ts,
          scope: entry.scope,
          level: entry.level,
          title: entry.title,
          detail: entry.detail,
          code: entry.code,
        },
        ...s.entries,
      ].slice(0, 40),
    })),
  dismiss: (id) => set((s) => ({ entries: s.entries.filter((e) => e.id !== id) })),
}))
