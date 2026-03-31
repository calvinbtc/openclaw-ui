export type AgentFileSource = 'gateway-agent-file' | 'gateway-agent-files' | 'local-draft-fallback'

export interface AgentFileCapabilitySet {
  list: boolean
  get: boolean
  set: boolean
  identity: boolean
}

export interface AgentFileEntry {
  name: string
  path?: string | null
  exists: boolean
  missing: boolean
  size?: number | null
  updatedAtMs?: number | null
}

export interface AgentFilePayload {
  agentId: string
  fileName: string
  exists: boolean
  missing: boolean
  content: string
  source: AgentFileSource
  readOnly: boolean
  fallbackReason: string | null
  path?: string | null
  size?: number | null
  updatedAtMs?: number | null
}

export interface AgentPersonaSourcePayload {
  agentId: string
  source: AgentFileSource
  capabilities: AgentFileCapabilitySet
  readOnly: boolean
  fallbackReason: string | null
  preferredFileName: string
  editableFileNames: string[]
  files: AgentFileEntry[]
  identity: {
    name: string | null
    avatar: string | null
    emoji: string | null
  } | null
}
