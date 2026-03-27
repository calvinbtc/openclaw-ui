/**
 * 将用户输入（http / https / ws / 无协议）规范为 Gateway WebSocket URL。
 * 面板后端与持久化文件均使用 ws:// 或 wss://。
 */
export function normalizeGatewayWsUrl(input: string): string {
  let s = input.trim()
  if (!s) throw new Error('URL 不能为空')
  if (s.startsWith('https://')) s = 'wss://' + s.slice(8)
  else if (s.startsWith('http://')) s = 'ws://' + s.slice(7)
  else if (!/^wss?:\/\//i.test(s)) s = 'ws://' + s
  return s.replace(/\/$/, '')
}

export function wsUrlToHttpDisplay(wsUrl: string): string {
  if (wsUrl.startsWith('wss://')) return 'https://' + wsUrl.slice(6)
  if (wsUrl.startsWith('ws://')) return 'http://' + wsUrl.slice(5)
  return wsUrl
}
