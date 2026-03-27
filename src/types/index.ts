export type AgentStatus = 'working' | 'idle' | 'error' | 'waiting' | 'paused'
export type TriggerType = 'manual' | 'scheduled' | 'event' | 'delegated'
export type TaskStatus = 'todo' | 'in_progress' | 'done' | 'cancelled'
export type LogLevel = 'INFO' | 'WARN' | 'ERROR' | 'DEBUG'

export interface Agent {
  id: string
  name: string
  role: string
  status: AgentStatus
  model: string
  provider: string
  currentTask: string
  triggerType: TriggerType
  tokensToday: number
  costToday: number
  contextUsage: number
  uptime: string
  memoryStatus: 'healthy' | 'warning' | 'error'
}

export interface Provider {
  id: string
  name: string
  type: string
  apiBase: string
  apiKeyMasked: string
  defaultModel: string
  models: string[]
  status: 'connected' | 'disconnected' | 'error'
  latency: number
  successRate: number
}

export interface TokenUsage {
  date: string
  inputTokens: number
  outputTokens: number
  cost: number
}

export interface Task {
  id: string
  title: string
  agentId: string
  agentName: string
  status: TaskStatus
  priority: 'high' | 'medium' | 'low'
  createdAt: string
  startedAt?: string
  completedAt?: string
  progress: number
  steps: TaskStep[]
}

export interface TaskStep {
  id: string
  description: string
  status: 'pending' | 'running' | 'completed' | 'failed'
  duration?: number
}

export interface LogEntry {
  id: string
  timestamp: string
  level: LogLevel
  agentId: string
  agentName: string
  message: string
}

export interface CollaborationNode {
  id: string
  agentName: string
  status: AgentStatus
}

export interface CollaborationEdge {
  from: string
  to: string
  label: string
  messageCount: number
}

export interface SystemResources {
  cpuUsage: number
  memoryUsage: number
  memoryTotal: number
  diskUsage: number
  diskTotal: number
}

export interface GatewayStatus {
  online: boolean
  version: string
  latestVersion: string
  uptime: string
  port: number
  activeAgents: number
  idleAgents: number
  errorAgents: number
}
