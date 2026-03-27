import { useState, useEffect, useCallback } from 'react'
import {
  Shield, Palette, CheckCircle2, XCircle, AlertTriangle, RefreshCw, Stethoscope, ArrowUpRight,
  Moon, Sun, Monitor, Globe, Key, FolderOpen, Server, Loader2, AlertCircle,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import { api } from '@/lib/api'
import { useGatewayStore } from '@/stores/gateway'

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

function resolveGatewayUrl(parsed: SettingsParsedConfig | null | undefined): string {
  const fromEnv = import.meta.env.VITE_OPENCLAW_GATEWAY_URL ?? import.meta.env.OPENCLAW_GATEWAY_URL
  if (fromEnv) return fromEnv.replace(/\/$/, '')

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
}: {
  label: string
  value: string
  type?: string
  desc?: string
  icon?: React.ElementType
  readOnly?: boolean
}) {
  return (
    <div className="space-y-1.5">
      <label className="text-sm font-medium flex items-center gap-1.5">
        {Icon && <Icon className="w-3.5 h-3.5 text-muted-foreground" />}
        {label}
      </label>
      <input
        type={type}
        value={value}
        readOnly={readOnly}
        className={cn(
          'w-full h-9 px-3 rounded-md border bg-background text-sm outline-none focus:ring-2 focus:ring-primary/50',
          readOnly && 'cursor-default opacity-90',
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

  const fetchSettings = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [c, h] = await Promise.all([api.config() as Promise<ConfigApiPayload>, api.health() as Promise<HealthApiPayload>])
      setConfigPayload(c)
      setHealthPayload(h)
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
  const gatewayUrl = resolveGatewayUrl(parsed)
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
      await refreshGateway()
    } catch (e) {
      setError(e instanceof Error ? e.message : '检测失败')
    } finally {
      setRechecking(false)
    }
  }

  const handleUpgrade = async () => {
    setUpgradeLoading(true)
    try {
      await api.updateRun()
    } finally {
      setUpgradeLoading(false)
    }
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
                <CardTitle className="text-base">Gateway 连接</CardTitle>
                <CardDescription>当前 OpenClaw Gateway 连接参数（只读，来自服务端配置）</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <InputField label="Gateway URL" value={gatewayUrl} icon={Globe} desc="环境变量 VITE_OPENCLAW_GATEWAY_URL / OPENCLAW_GATEWAY_URL 优先，否则根据当前主机与端口推断" readOnly />
                <InputField label="配置文件路径" value={configPath} icon={FolderOpen} desc="openclaw.json 路径（data.path）" readOnly />
                <InputField label="Gateway 端口" value={gatewayPort} icon={Server} desc={`绑定策略：${gatewayBind}`} readOnly />
                <Button size="sm" type="button" variant="secondary" disabled className="pointer-events-none opacity-70">
                  保存连接配置
                </Button>
                <p className="text-[11px] text-muted-foreground -mt-2">请在服务器上编辑配置文件或使用 OpenClaw CLI 修改 Gateway 设置</p>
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
                      className={cn(
                        'flex flex-col items-center gap-2 p-4 rounded-lg border transition-all hover:bg-accent',
                        theme.value === 'light' && 'border-primary bg-primary/5',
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
                <select className="h-9 px-3 rounded-md border bg-background text-sm outline-none w-full max-w-xs">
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
                <Button variant="outline" type="button" disabled={rechecking} onClick={() => void handleRecheck()}>
                  <Stethoscope className="w-4 h-4 mr-2" />
                  重新检测
                </Button>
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
                  <p className="text-muted-foreground">Gateway URL：{gatewayUrl}</p>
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
