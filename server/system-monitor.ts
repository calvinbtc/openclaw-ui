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

  return {
    cpuUsage: getCpuUsage(),
    memoryUsage: Math.round((usedMem / (1024 ** 3)) * 10) / 10,
    memoryTotal: Math.round((totalMem / (1024 ** 3)) * 10) / 10,
    diskUsage: disk.used,
    diskTotal: disk.total,
  }
}
