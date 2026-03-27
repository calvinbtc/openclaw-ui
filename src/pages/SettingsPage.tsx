import { useState, useEffect, useCallback } from 'react'
import {
  Shield, Palette, CheckCircle2, XCircle, AlertTriangle, RefreshCw, Stethoscope, ArrowUpRight,
  Moon, Sun, Monitor, Globe, Key, FolderOpen, Server, Loader2, AlertCircle, Download,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import { api } from '@/lib/api'
import { useGatewayStore } from '@/stores/gateway'
import { useThemeStore } from '@/stores/theme'
import { toast } from '@/lib/toast'

const REDACTED = '__OPENCLAW_REDACTED__'

interface SettingsParsedConfig {
  gateway?: {
    port?: number
    bind?: string
    controlUi?: { dangerouslyDisableDeviceAuth?: boolean }
    auth?: { mode?: string; token?: string }
  }
}

interface ConfigApiPayload {
  ok?: boolean
  data?: {
    path?: string
    parsed?: SettingsParsedConfig
  }
  error?: string
}

interface HealthApiPayload {
  ok?: boolean
  connected?: boolean
  hasScopes?: boolean
  pairingStatus?: string
}

/** 远端 Gateway 在 openclaw.json 中的 HTTP 访问地址（推断用，与「本面板连哪台 Gateway」无关） */
function inferGatewayHttpFromConfig(parsed: SettingsParsedConfig | null | undefined): string {
  const port = parsed?.gateway?.port ?? 18789
  if (typeof window === 'undefined') return `http://127.0.0.1:${port}`
  const { protocol, hostname } = window.location
  return `${protocol}//${hostname}:${port}`
}

function formatTokenDisplay(token: string | undefined): string {
  if (token == null || token === '') return '未配置'
  if (token === REDACTED) return '已配置（服务端已脱敏）'
  if (token.length <= 8) return '••••••••'
  return `${token.slice(0, 4)}…${token.slice(-4)}`
}

function InputField({
  label,
  value,
  type = 'text',
  desc,
  icon: Icon,
  readOnly,
  onChange,
}: {
  label: string
  value: string
  type?: string
  desc?: string
  icon?: React.ElementType
  readOnly?: boolean
  onChange?: (value: string) => void
}) {
  const locked = readOnly ?? !onChange
  return (
    <div className="space-y-1.5">
      <label className="text-sm font-medium flex items-center gap-1.5">
        {Icon && <Icon className="w-3.5 h-3.5 text-muted-foreground" />}
        {label}
      </label>
      <input
        type={type}
        value={value}
        readOnly={locked}
        onChange={onChange ? (e) => onChange(e.target.value) : undefined}
        className={cn(
          'w-full h-9 px-3 rounded-md border bg-background text-sm outline-none focus:ring-2 focus:ring-primary/50',
          locked && 'cursor-default opacity-90',
          !locked && 'cursor-text',
        )}
      />
      {desc && <p className="text-[11px] text-muted-foreground">{desc}</p>}
    </div>
  )
}

/** 面板本地选项（无 Gateway API，保持原有布局） */
function LocalToggleField({ label, desc, defaultOn = false }: { label: string; desc?: string; defaultOn?: boolean }) {
  const [on, setOn] = useState(defaultOn)
  return (
    <div className="flex items-center justify-between p-3 rounded-lg border">
      <div>
        <p className="text-sm font-medium">{label}</p>
        {desc && <p className="text-[11px] text-muted-foreground mt-0.5">{desc}</p>}
      </div>
      <button
        type="button"
        onClick={() => setOn(!on)}
        aria-pressed={on}
        className={cn(
          'w-10 h-5.5 rounded-full flex items-center transition-colors',
          on ? 'bg-primary justify-end' : 'bg-muted justify-start',
        )}
      >
        <div className="w-4.5 h-4.5 rounded-full bg-white shadow mx-0.5" />
      </button>
    </div>
  )
}

/** 反映服务端配置，仅展示（如 dangerous 开关） */
function ConfigToggleField({
  label,
  desc,
  on,
  disabled = true,
}: {
  label: string
  desc?: string
  on: boolean
  disabled?: boolean
}) {
  return (
    <div className="flex items-center justify-between p-3 rounded-lg border">
      <div>
        <p className="text-sm font-medium">{label}</p>
        {desc && <p className="text-[11px] text-muted-foreground mt-0.5">{desc}</p>}
      </div>
      <button
        type="button"
        disabled={disabled}
        aria-pressed={on}
        className={cn(
          'w-10 h-5.5 rounded-full flex items-center transition-colors',
          disabled && 'opacity-60 cursor-not-allowed',
          on ? 'bg-primary justify-end' : 'bg-muted justify-start',
        )}
      >
        <div className="w-4.5 h-4.5 rounded-full bg-white shadow mx-0.5" />
      </button>
    </div>
  )
}

function pairingLabel(status: string): string {
  if (status === 'approved') return '已通过'
  if (status === 'pending') return '待配对'
  return '无'
}

function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

export default function SettingsPage() {
  const connected = useGatewayStore((s) => s.connected)
  const hasScopes = useGatewayStore((s) => s.hasScopes)
  const pairingStatus = useGatewayStore((s) => s.pairingStatus)
  const updateAvailable = useGatewayStore((s) => s.updateAvailable)
  const agents = useGatewayStore((s) => s.agents)
  const refreshGateway = useGatewayStore((s) => s.refresh)

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [configPayload, setConfigPayload] = useState<ConfigApiPayload | null>(null)
  const [healthPayload, setHealthPayload] = useState<HealthApiPayload | null>(null)
  const [rechecking, setRechecking] = useState(false)
  const [upgradeLoading, setUpgradeLoading] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [language, setLanguage] = useState(() => {
    if (typeof window === 'undefined') return 'zh-CN'
    return window.localStorage.getItem('openclaw-ui-language') || 'zh-CN'
  })
  const [panelGw, setPanelGw] = useState<{
    wsUrl: string
    displayUrl: string
    source: 'panel' | 'env' | 'default'
  } | null>(null)
  const [draftPanelUrl, setDraftPanelUrl] = useState('')
  const [savingPanelGw, setSavingPanelGw] = useState(false)
  const { themeMode, setTheme } = useThemeStore()

  const fetchSettings = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [c, h] = await Promise.all([api.config() as Promise<ConfigApiPayload>, api.health() as Promise<HealthApiPayload>])
      setConfigPayload(c)
      setHealthPayload(h)
      try {
        const pg = await api.panelGatewayGet()
        if (pg.ok && pg.data) {
          setPanelGw(pg.data)
          setDraftPanelUrl(pg.data.displayUrl)
        }
      } catch {
        setPanelGw(null)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '加载失败')
      setConfigPayload(null)
      setHealthPayload(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void fetchSettings()
  }, [fetchSettings])

  const parsed = configPayload?.data?.parsed
  const configPath = configPayload?.data?.path ?? '—'
  const inferredGatewayHttp = inferGatewayHttpFromConfig(parsed)
  const diagnosticGatewayUrl = panelGw?.displayUrl ?? panelGw?.wsUrl ?? inferredGatewayHttp
  const gatewayPort = parsed?.gateway?.port != null ? String(parsed.gateway.port) : '—'
  const gatewayBind = parsed?.gateway?.bind ?? '—'
  const authMode = parsed?.gateway?.auth?.mode ?? '—'
  const deviceAuthDisabled = parsed?.gateway?.controlUi?.dangerouslyDisableDeviceAuth === true
  const tokenDisplay = formatTokenDisplay(parsed?.gateway?.auth?.token)

  const healthConnected = healthPayload?.connected ?? connected
  const healthHasScopes = healthPayload?.hasScopes ?? hasScopes
  const healthPairing = healthPayload?.pairingStatus ?? pairingStatus

  const currentVersion = updateAvailable?.currentVersion ?? '—'
  const latestVersion = updateAvailable?.latestVersion ?? '—'
  const updateMismatch =
    updateAvailable &&
    updateAvailable.currentVersion &&
    updateAvailable.latestVersion &&
    updateAvailable.currentVersion !== updateAvailable.latestVersion

  const handleRecheck = async () => {
    setRechecking(true)
    setError(null)
    try {
      const h = await api.health() as HealthApiPayload
      setHealthPayload(h)
      try {
        const pg = await api.panelGatewayGet()
        if (pg.ok && pg.data) {
          setPanelGw(pg.data)
          setDraftPanelUrl(pg.data.displayUrl)
        }
      } catch {
        /* 旧版后端无此接口 */
      }
      await refreshGateway()
    } catch (e) {
      setError(e instanceof Error ? e.message : '检测失败')
    } finally {
      setRechecking(false)
    }
  }

  const handleSavePanelGateway = async () => {
    setSavingPanelGw(true)
    try {
      const res = (await api.panelGatewaySet(draftPanelUrl.trim())) as {
        ok?: boolean
        data?: { wsUrl: string; displayUrl: string; source: string }
        error?: string
      }
      if (!res.ok) throw new Error(res.error || '保存失败')
      if (res.data) {
        setPanelGw({
          wsUrl: res.data.wsUrl,
          displayUrl: res.data.displayUrl,
          source: res.data.source as 'panel' | 'env' | 'default',
        })
        setDraftPanelUrl(res.data.displayUrl)
      }
      toast('已保存并重连 Gateway', 'success')
      await refreshGateway()
    } catch (e) {
      toast(e instanceof Error ? e.message : '保存失败', 'error')
    } finally {
      setSavingPanelGw(false)
    }
  }

  const handleClearPanelGateway = async () => {
    if (!window.confirm('将删除面板本地保存的地址，并按环境变量 OPENCLAW_GATEWAY_URL（或内置默认）重新连接，是否继续？')) return
    setSavingPanelGw(true)
    try {
      const res = (await api.panelGatewayClear()) as {
        ok?: boolean
        data?: { wsUrl: string; displayUrl: string; source: string }
        error?: string
      }
      if (!res.ok) throw new Error(res.error || '恢复失败')
      if (res.data) {
        setPanelGw({
          wsUrl: res.data.wsUrl,
          displayUrl: res.data.displayUrl,
          source: res.data.source as 'panel' | 'env' | 'default',
        })
        setDraftPanelUrl(res.data.displayUrl)
      }
      toast('已恢复为环境变量/默认地址', 'success')
      await refreshGateway()
    } catch (e) {
      toast(e instanceof Error ? e.message : '恢复失败', 'error')
    } finally {
      setSavingPanelGw(false)
    }
  }

  const handleUpgrade = async () => {
    setUpgradeLoading(true)
    try {
      await api.updateRun()
      toast('已触发升级任务', 'success')
    } catch (e) {
      toast(e instanceof Error ? e.message : '触发升级失败', 'error')
    } finally {
      setUpgradeLoading(false)
    }
  }

  const handleExportReport = async () => {
    setExporting(true)
    try {
      const snapshot = await api.snapshot()
      const payload = {
        exportedAt: new Date().toISOString(),
        gatewayUrl: diagnosticGatewayUrl,
        panelGatewayWs: panelGw?.wsUrl,
        panelGatewaySource: panelGw?.source,
        configPath,
        health: {
          connected: healthConnected,
          hasScopes: healthHasScopes,
          pairingStatus: healthPairing,
        },
        config: parsed ?? null,
        gatewaySnapshot: (snapshot as { data?: unknown }).data ?? null,
      }
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      downloadTextFile(`openclaw-diagnostic-${stamp}.json`, JSON.stringify(payload, null, 2), 'application/json;charset=utf-8')
      toast('诊断报告已导出', 'success')
    } catch (e) {
      toast(e instanceof Error ? e.message : '导出诊断报告失败', 'error')
    } finally {
      setExporting(false)
    }
  }

  const handleLanguageChange = (next: string) => {
    setLanguage(next)
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('openclaw-ui-language', next)
    }
    toast(next === 'zh-CN' ? '已切换为简体中文' : '已切换为 English', 'success')
  }

  const connectionChecks: {
    name: string
    status: 'ok' | 'partial' | 'missing'
    detail: string
  }[] = [
    {
      name: 'Gateway 连接',
      status: healthConnected ? 'ok' : 'missing',
      detail: healthConnected ? '与控制端连接正常' : '未连接 Gateway',
    },
    {
      name: 'OAuth 权限范围',
      status: healthHasScopes ? 'ok' : 'partial',
      detail: healthHasScopes ? '已具备所需 scopes' : '缺少或未验证 scopes',
    },
    {
      name: '设备配对',
      status: healthPairing === 'approved' ? 'ok' : healthPairing === 'pending' ? 'partial' : 'missing',
      detail: `状态：${pairingLabel(healthPairing)}`,
    },
  ]

  const securityGood = authMode && authMode !== 'none' && !deviceAuthDisabled

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">系统设置</h1>
        <p className="text-sm text-muted-foreground mt-1">管理连接、安全、外观及版本配置</p>
      </div>

      {error && (
        <Card className="border-rose-500/30 bg-rose-500/5">
          <CardContent className="p-4 flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2 text-sm text-rose-600">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {error}
            </div>
            <Button variant="outline" size="sm" onClick={() => void fetchSettings()}>
              重试
            </Button>
          </CardContent>
        </Card>
      )}

      {loading ? (
        <div className="flex flex-col items-center justify-center py-24 text-muted-foreground gap-3">
          <Loader2 className="w-8 h-8 animate-spin" />
          <span className="text-sm">加载设置…</span>
        </div>
      ) : (
        <Tabs defaultValue="connection" className="space-y-4">
          <TabsList className="flex-wrap h-auto gap-1">
            <TabsTrigger value="connection">连接配置</TabsTrigger>
            <TabsTrigger value="security">安全设置</TabsTrigger>
            <TabsTrigger value="appearance">外观</TabsTrigger>
            <TabsTrigger value="version">版本与诊断</TabsTrigger>
            <TabsTrigger value="about">关于</TabsTrigger>
          </TabsList>

          {/* Connection */}
          <TabsContent value="connection" className="space-y-4">
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-base">本面板连接的 Gateway</CardTitle>
                  {panelGw && (
                    <Badge variant="secondary" className="text-[10px] font-normal">
                      {panelGw.source === 'panel'
                        ? '已写入 .openclaw-panel'
                        : panelGw.source === 'env'
                          ? '来自 OPENCLAW_GATEWAY_URL'
                          : '内置默认'}
                    </Badge>
                  )}
                </div>
                <CardDescription>
                  决定<strong>运行本面板 Node 服务</strong>连接哪一台 Gateway（本地 / 局域网 IP / 域名均可）。保存后写入项目目录下{' '}
                  <code className="text-xs bg-muted px-1 rounded">.openclaw-panel/gateway-target.json</code> 并自动重连；与远端{' '}
                  <code className="text-xs bg-muted px-1">openclaw.json</code> 不是同一文件。
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <InputField
                  label="Gateway URL"
                  value={draftPanelUrl}
                  onChange={setDraftPanelUrl}
                  icon={Globe}
                  desc="支持 http://、https:// 或 ws://、wss://。示例：http://192.168.1.196:18789"
                />
                {panelGw && (
                  <p className="text-[11px] text-muted-foreground font-mono break-all">实际 WebSocket：{panelGw.wsUrl}</p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    type="button"
                    disabled={savingPanelGw || !draftPanelUrl.trim()}
                    onClick={() => void handleSavePanelGateway()}
                  >
                    {savingPanelGw ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : null}
                    保存并重连
                  </Button>
                  {panelGw?.source === 'panel' && (
                    <Button size="sm" type="button" variant="outline" disabled={savingPanelGw} onClick={() => void handleClearPanelGateway()}>
                      改用环境变量/默认
                    </Button>
                  )}
                </div>
                <div className="border-t pt-4 space-y-3">
                  <p className="text-xs font-medium text-muted-foreground">远端 Gateway 配置快照（只读，来自 config.get）</p>
                  <InputField label="配置文件路径" value={configPath} icon={FolderOpen} desc="openclaw.json 路径（data.path）" readOnly />
                  <InputField label="Gateway 端口" value={gatewayPort} icon={Server} desc={`绑定策略：${gatewayBind}`} readOnly />
                  <InputField
                    label="从当前页推断的 HTTP 地址（仅供参考）"
                    value={inferredGatewayHttp}
                    icon={Server}
                    desc="若网关跑在另一台机器，此值可能不等于实际上游；请以顶部「本面板连接」为准"
                    readOnly
                  />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">连接健康检测</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-3">
                  {connectionChecks.map((item) => (
                    <div key={item.name} className="flex items-center justify-between p-3 rounded-lg border">
                      <div className="flex items-center gap-3">
                        {item.status === 'ok' && <CheckCircle2 className="w-4 h-4 text-emerald-500" />}
                        {item.status === 'partial' && <AlertTriangle className="w-4 h-4 text-amber-500" />}
                        {item.status === 'missing' && <XCircle className="w-4 h-4 text-gray-400" />}
                        <div>
                          <p className="text-sm font-medium">{item.name}</p>
                          <p className="text-[11px] text-muted-foreground">{item.detail}</p>
                        </div>
                      </div>
                      <Badge variant={item.status === 'ok' ? 'success' : item.status === 'partial' ? 'warning' : 'secondary'} className="text-[10px]">
                        {item.status === 'ok' ? '正常' : item.status === 'partial' ? '部分' : '异常'}
                      </Badge>
                    </div>
                  ))}
                </div>
                <Button variant="outline" size="sm" className="mt-3" type="button" disabled={rechecking} onClick={() => void handleRecheck()}>
                  <RefreshCw className={cn('w-3.5 h-3.5 mr-1.5', rechecking && 'animate-spin')} />
                  重新检测
                </Button>
              </CardContent>
            </Card>
          </TabsContent>

          {/* Security */}
          <TabsContent value="security" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">访问鉴权</CardTitle>
                <CardDescription>配置面板的访问控制；鉴权模式与 Token 来自 Gateway</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <InputField label="访问 Token" value={tokenDisplay} type="password" icon={Key} desc={`gateway.auth.token（当前模式：${authMode}）`} readOnly />
                <ConfigToggleField
                  label="启用鉴权"
                  desc={`gateway.auth.mode = ${authMode}；关闭后面板无需 Token 即可访问（仅限开发环境）`}
                  on={!!authMode && authMode !== '—' && authMode !== 'none'}
                />
                <LocalToggleField label="只读模式" desc="开启后禁止所有变更操作" defaultOn />
                <LocalToggleField label="变更操作" desc="允许通过面板执行重启、删除等操作" defaultOn={false} />
                <ConfigToggleField
                  label="关闭设备鉴权（危险）"
                  desc="gateway.controlUi.dangerouslyDisableDeviceAuth"
                  on={deviceAuthDisabled}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">安全风险摘要</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div
                  className={cn(
                    'p-4 rounded-lg border',
                    securityGood ? 'bg-emerald-500/10 border-emerald-500/20' : 'bg-amber-500/10 border-amber-500/20',
                  )}
                >
                  <div className="flex items-center gap-2">
                    <Shield className={cn('w-5 h-5', securityGood ? 'text-emerald-500' : 'text-amber-500')} />
                    <span className={cn('font-semibold text-sm', securityGood ? 'text-emerald-600' : 'text-amber-700')}>
                      安全等级：{securityGood ? '良好' : '需关注'}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground mt-2">
                    {securityGood
                      ? `当前鉴权模式为「${authMode}」，且未关闭设备鉴权。`
                      : deviceAuthDisabled
                        ? '已启用「危险」选项：设备鉴权被关闭，请确认网络环境可信。'
                        : '请确认 Gateway 鉴权模式符合预期。'}
                  </p>
                </div>
                {deviceAuthDisabled && (
                  <div className="flex items-center justify-between p-3 rounded-lg border border-amber-500/30">
                    <div className="flex items-center gap-2">
                      <Badge variant="warning" className="text-[10px]">风险高</Badge>
                      <span className="text-sm">设备鉴权已关闭</span>
                    </div>
                    <span className="text-xs text-muted-foreground">建议仅在隔离环境使用</span>
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          {/* Appearance */}
          <TabsContent value="appearance" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">主题</CardTitle>
                <CardDescription>选择界面主题风格</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-3 gap-3">
                  {[
                    { icon: Sun, label: '亮色', value: 'light' },
                    { icon: Moon, label: '暗色', value: 'dark' },
                    { icon: Monitor, label: '跟随系统', value: 'system' },
                  ].map((theme) => (
                    <button
                      key={theme.value}
                      type="button"
                      onClick={() => {
                        setTheme(theme.value as 'light' | 'dark' | 'system')
                        toast(`已切换为${theme.label}主题`, 'success')
                      }}
                      className={cn(
                        'flex flex-col items-center gap-2 p-4 rounded-lg border transition-all hover:bg-accent',
                        themeMode === theme.value && 'border-primary bg-primary/5',
                      )}
                    >
                      <theme.icon className="w-6 h-6" />
                      <span className="text-sm font-medium">{theme.label}</span>
                    </button>
                  ))}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">语言</CardTitle>
              </CardHeader>
              <CardContent>
                <select
                  className="h-9 px-3 rounded-md border bg-background text-sm outline-none w-full max-w-xs"
                  value={language}
                  onChange={(e) => handleLanguageChange(e.target.value)}
                >
                  <option value="zh-CN">简体中文</option>
                  <option value="en">English</option>
                </select>
              </CardContent>
            </Card>
          </TabsContent>

          {/* Version & Diagnosis */}
          <TabsContent value="version" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">版本信息</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="p-3 rounded-lg bg-muted/50">
                    <p className="text-[11px] text-muted-foreground">当前版本</p>
                    <p className="text-lg font-bold mt-0.5">{currentVersion}</p>
                  </div>
                  <div className="p-3 rounded-lg bg-muted/50">
                    <p className="text-[11px] text-muted-foreground">最新版本</p>
                    <p className="text-lg font-bold mt-0.5 text-primary">{latestVersion}</p>
                  </div>
                  <div className="p-3 rounded-lg bg-muted/50">
                    <p className="text-[11px] text-muted-foreground">更新通道</p>
                    <p className="text-lg font-bold mt-0.5">stable</p>
                  </div>
                </div>
                {updateMismatch && (
                  <div className="p-3 rounded-lg border border-amber-500/30 bg-amber-500/5">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div className="flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 text-amber-500" />
                        <span className="text-sm font-medium">有新版本可用</span>
                      </div>
                      <Button size="sm" type="button" disabled={upgradeLoading} onClick={() => void handleUpgrade()}>
                        <ArrowUpRight className="w-3.5 h-3.5 mr-1.5" />
                        {upgradeLoading ? '执行中…' : `升级到 ${latestVersion}`}
                      </Button>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">故障诊断</CardTitle>
                <CardDescription>基于当前连接与配置的快照</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" type="button" disabled={rechecking} onClick={() => void handleRecheck()}>
                    <Stethoscope className="w-4 h-4 mr-2" />
                    重新检测
                  </Button>
                  <Button variant="outline" type="button" disabled={exporting} onClick={() => void handleExportReport()}>
                    <Download className={cn('w-4 h-4 mr-2', exporting && 'animate-pulse')} />
                    {exporting ? '导出中…' : '导出诊断报告'}
                  </Button>
                </div>
                <div className="p-4 rounded-lg bg-muted/50 font-mono text-xs space-y-1">
                  <p className={healthConnected ? 'text-emerald-500' : 'text-rose-500'}>
                    {healthConnected ? '✓' : '✗'} Gateway 连接（{healthConnected ? '已连接' : '未连接'}）
                  </p>
                  <p className={healthHasScopes ? 'text-emerald-500' : 'text-amber-500'}>
                    {healthHasScopes ? '✓' : '⚠'} OAuth scopes（{healthHasScopes ? '已就绪' : '未就绪'}）
                  </p>
                  <p className="text-emerald-500">✓ 配对状态：{pairingLabel(healthPairing)}</p>
                  <p className={configPath !== '—' ? 'text-emerald-500' : 'text-amber-500'}>
                    {configPath !== '—' ? '✓' : '⚠'} 配置文件：{configPath}
                  </p>
                  <p className="text-emerald-500">✓ 已加载代理配置：{agents.length} 个</p>
                  <p className="text-muted-foreground">面板连接 Gateway：{diagnosticGatewayUrl}</p>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* About */}
          <TabsContent value="about" className="space-y-4">
            <Card>
              <CardContent className="p-6 text-center space-y-4">
                <div className="w-16 h-16 rounded-2xl bg-primary flex items-center justify-center text-primary-foreground font-bold text-xl mx-auto">
                  OC
                </div>
                <div>
                  <h2 className="text-xl font-bold">OpenClaw UI</h2>
                  <p className="text-sm text-muted-foreground mt-1">AI 员工团队可视化控制面板</p>
                </div>
                <p className="text-sm text-muted-foreground max-w-md mx-auto">
                  让 OpenClaw 的 AI Agent 团队工作状态从"黑盒"变成"透明办公室"，看得见、管得住、调得动。
                </p>
                <div className="flex justify-center gap-4 text-xs text-muted-foreground">
                  <span>版本 {currentVersion}</span>
                  <span>·</span>
                  <span>MIT License</span>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      )}
    </div>
  )
}
