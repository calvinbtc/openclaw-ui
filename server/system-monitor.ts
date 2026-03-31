/**
 * 运行 Node 后端的机器上的 CPU/内存/磁盘占用（供仪表盘展示）。
 * 与 OpenClaw Gateway 所在主机可能不同；分布式部署时该数据仅代表面板后端所在节点。
 */
import os from 'os'
import { execSync } from 'child_process'

export interface SystemResources {
  cpuUsage: number
  memoryUsage: number
  memoryTotal: number
  diskUsage: number
  diskTotal: number
  source: 'panel-local' | 'shared-host'
  sourceLabel: string
  sourceHost: string
  targetHost: string | null
  targetIp: string | null
  targetPlatform: string | null
  targetLabel: string
  sameHostDeployment: boolean
  remoteMetricsAvailable: boolean
  remoteMetricsHint: string
  nodeTransportAvailable: boolean
  connectedNodeCount: number
  nodeCountSource: 'presence' | 'node.list'
}

interface GatewayPresenceLike {
  host?: unknown
  ip?: unknown
  platform?: unknown
  reason?: unknown
  mode?: unknown
}

function normalized(value: string | null | undefined): string | null {
  return value && value.trim() ? value.trim().toLowerCase() : null
}

function shortHost(value: string | null | undefined): string | null {
  const normalizedValue = normalized(value)
  if (!normalizedValue) return null
  return normalizedValue.split('.')[0] || normalizedValue
}

function localHostAliases(): Set<string> {
  const aliases = new Set<string>(['localhost', '127.0.0.1', '::1'])
  const hostname = os.hostname()
  const normalizedHost = normalized(hostname)
  const normalizedShort = shortHost(hostname)
  if (normalizedHost) aliases.add(normalizedHost)
  if (normalizedShort) aliases.add(normalizedShort)
  const interfaces = os.networkInterfaces()
  for (const items of Object.values(interfaces)) {
    for (const item of items ?? []) {
      if (item.address) aliases.add(item.address.toLowerCase())
    }
  }
  return aliases
}

function isSameHost(targetHost: string | null, targetIp: string | null): boolean {
  const aliases = localHostAliases()
  const candidates = [
    normalized(targetHost),
    shortHost(targetHost),
    normalized(targetIp),
  ].filter(Boolean) as string[]
  return candidates.some((item) => aliases.has(item))
}

let prevCpuIdle = 0
let prevCpuTotal = 0

function getCpuUsage(): number {
  const cpus = os.cpus()
  let idle = 0
  let total = 0

  for (const cpu of cpus) {
    idle += cpu.times.idle
    total += cpu.times.user + cpu.times.nice + cpu.times.sys + cpu.times.irq + cpu.times.idle
  }

  const idleDiff = idle - prevCpuIdle
  const totalDiff = total - prevCpuTotal
  prevCpuIdle = idle
  prevCpuTotal = total

  if (totalDiff === 0) return 0
  return Math.round((1 - idleDiff / totalDiff) * 100)
}

function getDiskUsage(): { used: number; total: number } {
  try {
    if (process.platform === 'win32') {
      const output = execSync(
        'wmic logicaldisk where "DriveType=3" get Size,FreeSpace /format:csv',
        { encoding: 'utf-8', timeout: 5000 }
      )
      let totalSize = 0
      let totalFree = 0
      for (const line of output.trim().split('\n').slice(1)) {
        const parts = line.trim().split(',')
        if (parts.length >= 3) {
          const free = parseInt(parts[1], 10) || 0
          const size = parseInt(parts[2], 10) || 0
          totalFree += free
          totalSize += size
        }
      }
      const totalGB = totalSize / (1024 ** 3)
      const usedGB = (totalSize - totalFree) / (1024 ** 3)
      return { used: Math.round(usedGB * 10) / 10, total: Math.round(totalGB * 10) / 10 }
    } else {
      const output = execSync("df -k / | tail -1 | awk '{print $2, $3}'", {
        encoding: 'utf-8',
        timeout: 5000,
      })
      const [totalKB, usedKB] = output.trim().split(/\s+/).map(Number)
      return {
        used: Math.round((usedKB / (1024 ** 2)) * 10) / 10,
        total: Math.round((totalKB / (1024 ** 2)) * 10) / 10,
      }
    }
  } catch {
    return { used: 0, total: 0 }
  }
}

export function getSystemResources(): SystemResources {
  const totalMem = os.totalmem()
  const freeMem = os.freemem()
  const usedMem = totalMem - freeMem
  const disk = getDiskUsage()
  const host = os.hostname()

  return {
    cpuUsage: getCpuUsage(),
    memoryUsage: Math.round((usedMem / (1024 ** 3)) * 10) / 10,
    memoryTotal: Math.round((totalMem / (1024 ** 3)) * 10) / 10,
    diskUsage: disk.used,
    diskTotal: disk.total,
    source: 'panel-local',
    sourceLabel: '控制面板后端宿主机',
    sourceHost: host,
    targetHost: null,
    targetIp: null,
    targetPlatform: null,
    targetLabel: '尚未识别 OpenClaw 目标主机',
    sameHostDeployment: false,
    remoteMetricsAvailable: false,
    remoteMetricsHint: '当前仍使用控制面板后端宿主机资源',
    nodeTransportAvailable: false,
    connectedNodeCount: 0,
    nodeCountSource: 'presence',
  }
}

export function attachGatewayTarget(
  resources: SystemResources,
  presenceList: unknown,
  methods: string[] = [],
  connectedNodeCountOverride?: number | null,
): SystemResources {
  const list = Array.isArray(presenceList)
    ? presenceList.filter((item): item is GatewayPresenceLike => item != null && typeof item === 'object')
    : []
  const first = list.find((item) => item.reason === 'self' || item.mode === 'gateway') ?? list[0] ?? null

  const targetHost =
    first && typeof first.host === 'string' && first.host.trim()
      ? first.host.trim()
      : null
  const targetIp =
    first && typeof first.ip === 'string' && first.ip.trim()
      ? first.ip.trim()
      : null
  const targetPlatform =
    first && typeof first.platform === 'string' && first.platform.trim()
      ? first.platform.trim()
      : null

  const targetLabel = targetHost
    ? `当前连接的 OpenClaw 主机：${targetHost}${targetIp ? ` (${targetIp})` : ''}`
    : '尚未识别 OpenClaw 目标主机'
  const sameHostDeployment = isSameHost(targetHost, targetIp)

  const remoteMetricsMethods = new Set([
    'system.resources',
    'system.metrics',
    'node.metrics',
    'host.metrics',
    'telemetry.status',
  ])
  const nodeTransportAvailable = methods.includes('node.invoke') && methods.includes('node.list')
  const connectedNodeCount =
    typeof connectedNodeCountOverride === 'number' && connectedNodeCountOverride >= 0
      ? connectedNodeCountOverride
      : list.filter((item) => item.mode === 'node').length
  const remoteMetricsAvailable = sameHostDeployment ? true : methods.some((item) => remoteMetricsMethods.has(item))
  const remoteMetricsHint = sameHostDeployment
    ? '当前控制面板后端与 OpenClaw 部署在同一台宿主机，本地采集结果即可视为目标主机资源'
    : '当前产品以同机部署为准。若控制面板与 OpenClaw 分机部署，页面仅保证识别目标 OpenClaw 主机，并继续展示控制面板宿主机资源。'

  return {
    ...resources,
    source: sameHostDeployment ? 'shared-host' : resources.source,
    sourceLabel: sameHostDeployment ? '控制面板与 OpenClaw 同机' : resources.sourceLabel,
    targetHost,
    targetIp,
    targetPlatform,
    targetLabel,
    sameHostDeployment,
    remoteMetricsAvailable,
    remoteMetricsHint,
    nodeTransportAvailable,
    connectedNodeCount,
    nodeCountSource:
      typeof connectedNodeCountOverride === 'number' && connectedNodeCountOverride >= 0
        ? 'node.list'
        : 'presence',
  }
}

function asObject(value: unknown): Record<string, unknown> | null {
  return value != null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

export function extractNodeCount(nodeListPayload: unknown): number {
  if (Array.isArray(nodeListPayload)) return nodeListPayload.length
  const root = asObject(nodeListPayload)
  if (!root) return 0
  if (Array.isArray(root.nodes)) return root.nodes.length
  const data = asObject(root.data)
  if (data && Array.isArray(data.nodes)) return data.nodes.length
  return 0
}
