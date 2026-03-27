/**
 * 面板本地覆盖：Gateway WebSocket 地址，写入运行 Node 时的当前工作目录下 `.openclaw-panel/`。
 * 优先级：见 server/index.ts（本文件 > 环境变量 OPENCLAW_GATEWAY_URL > 默认）。
 */
import fs from 'fs'
import path from 'path'
import { normalizeGatewayWsUrl } from './gateway-url'

const DATA_DIR = '.openclaw-panel'
const GATEWAY_FILE = 'gateway-target.json'

function filePath(): string {
  return path.join(DATA_DIR, GATEWAY_FILE)
}

export function readPanelGatewayUrl(): string | null {
  try {
    const p = filePath()
    if (!fs.existsSync(p)) return null
    const j = JSON.parse(fs.readFileSync(p, 'utf-8')) as { url?: string }
    const u = j.url
    if (typeof u !== 'string' || !u.trim()) return null
    return normalizeGatewayWsUrl(u)
  } catch {
    return null
  }
}

export function writePanelGatewayUrl(wsUrl: string): void {
  const normalized = normalizeGatewayWsUrl(wsUrl)
  fs.mkdirSync(DATA_DIR, { recursive: true })
  fs.writeFileSync(filePath(), JSON.stringify({ url: normalized }, null, 2), 'utf-8')
}

export function clearPanelGatewayFile(): void {
  try {
    fs.unlinkSync(filePath())
  } catch {
    /* ignore */
  }
}

export function panelGatewaySource(): 'panel' | 'env' | 'default' {
  if (readPanelGatewayUrl()) return 'panel'
  if (process.env.OPENCLAW_GATEWAY_URL?.trim()) return 'env'
  return 'default'
}
