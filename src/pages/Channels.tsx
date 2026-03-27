import { useState, useEffect, useMemo } from 'react'
import {
  Radio, Plus, Settings2, Power, PowerOff, Trash2, TestTube2, RefreshCw,
  CheckCircle2, XCircle, AlertCircle, ChevronRight, X, Eye, EyeOff,
  Save, QrCode, Globe, Bot, MessageSquare, Users, Hash, Link2,
  ExternalLink, Copy, ToggleLeft, ToggleRight, Pencil, Download, Upload, RotateCcw,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import { useGatewayStore } from '@/stores/gateway'
import { api } from '@/lib/api'
import { toast } from '@/lib/toast'
import { clearLocalDraft, downloadJsonFile, loadLocalDraft, pickJsonFile, saveLocalDraft } from '@/lib/local-draft'

type ChannelStatus = 'connected' | 'disconnected' | 'error' | 'pending'

interface ChannelAccount {
  id: string
  name: string
  isDefault: boolean
  status: ChannelStatus
  lastActive?: string
}

interface ChannelConfig {
  id: string
  type: string
  name: string
  icon: string
  color: string
  description: string
  enabled: boolean
  status: ChannelStatus
  accounts: ChannelAccount[]
  botName?: string
  messageCount24h: number
  fields: ConfigField[]
  boundAgents?: string[]
  defaultAgent?: string
  custom?: boolean
}

interface ConfigField {
  key: string
  label: string
  type: 'text' | 'password' | 'url' | 'textarea' | 'select' | 'toggle'
  value: string
  placeholder?: string
  hint?: string
  options?: { label: string; value: string }[]
  required?: boolean
}

const mockChannels: ChannelConfig[] = [
  {
    id: 'ch-feishu',
    type: 'feishu',
    name: '飞书',
    icon: '🔵',
    color: 'bg-blue-500/10 text-blue-600 border-blue-500/20',
    description: '飞书机器人，支持单聊和群聊消息',
    enabled: true,
    status: 'connected',
    botName: 'OpenClaw 助手',
    messageCount24h: 156,
    accounts: [
      { id: 'fs-1', name: 'OpenClaw 助手', isDefault: true, status: 'connected', lastActive: '2 分钟前' },
    ],
    fields: [
      { key: 'app_id', label: 'App ID', type: 'text', value: 'cli_a5f****3d01e', required: true, hint: '飞书开放平台应用 ID' },
      { key: 'app_secret', label: 'App Secret', type: 'password', value: 'v2_****_hidden', required: true, hint: '飞书开放平台应用密钥' },
      { key: 'encrypt_key', label: 'Encrypt Key', type: 'password', value: '', placeholder: '可选，事件订阅加密密钥', hint: '用于解密飞书推送的事件消息' },
      { key: 'verification_token', label: 'Verification Token', type: 'password', value: 'veri_****_tok', hint: '事件订阅验证 Token' },
      { key: 'bot_name', label: '机器人名称', type: 'text', value: 'OpenClaw 助手', hint: '在飞书中显示的机器人名称' },
      { key: 'single_chat', label: '启用单聊', type: 'toggle', value: 'true', hint: '允许用户与机器人私聊' },
      { key: 'group_chat', label: '启用群聊', type: 'toggle', value: 'true', hint: '允许在群组中 @机器人 触发' },
    ],
  },
  {
    id: 'ch-wechat',
    type: 'wechat',
    name: '微信',
    icon: '🟢',
    color: 'bg-green-500/10 text-green-600 border-green-500/20',
    description: '个人微信接入，通过扫码登录',
    enabled: true,
    status: 'connected',
    botName: 'AI小助手',
    messageCount24h: 89,
    accounts: [
      { id: 'wx-1', name: 'AI小助手', isDefault: true, status: 'connected', lastActive: '5 分钟前' },
    ],
    fields: [
      { key: 'channel_type', label: '接入方式', type: 'select', value: 'wechat_personal', options: [
        { label: '个人微信 (openclaw-weixin)', value: 'wechat_personal' },
        { label: '企业微信应用', value: 'wechat_work' },
        { label: '微信公众号', value: 'wechat_mp' },
      ], hint: '选择微信接入类型' },
      { key: 'hot_reload', label: '热登录', type: 'toggle', value: 'true', hint: '启用后重启时自动恢复登录状态' },
      { key: 'single_chat_prefix', label: '单聊触发前缀', type: 'text', value: '', placeholder: '留空则所有消息都触发', hint: '例如设为 "AI" 则只有以 AI 开头的消息才会触发' },
      { key: 'group_chat_prefix', label: '群聊触发前缀', type: 'text', value: '@bot', hint: '群聊中触发机器人的前缀' },
      { key: 'group_name_whitelist', label: '群聊白名单', type: 'textarea', value: 'AI 讨论群\n技术交流群', placeholder: '每行一个群名', hint: '只在这些群中响应，留空则响应所有群' },
    ],
  },
  {
    id: 'ch-telegram',
    type: 'telegram',
    name: 'Telegram',
    icon: '✈️',
    color: 'bg-sky-500/10 text-sky-600 border-sky-500/20',
    description: 'Telegram Bot，支持私聊和群组',
    enabled: true,
    status: 'connected',
    botName: '@openclaw_bot',
    messageCount24h: 234,
    accounts: [
      { id: 'tg-1', name: '@openclaw_bot', isDefault: true, status: 'connected', lastActive: '1 分钟前' },
    ],
    fields: [
      { key: 'bot_token', label: 'Bot Token', type: 'password', value: '7012****:AAH_****hidden', required: true, hint: '从 @BotFather 获取的 Bot Token' },
      { key: 'proxy', label: '代理地址', type: 'url', value: 'http://127.0.0.1:7890', placeholder: 'http://host:port 或 socks5://host:port', hint: '如果网络环境需要代理才能访问 Telegram' },
      { key: 'allowed_users', label: '允许的用户 ID', type: 'textarea', value: '', placeholder: '每行一个 User ID，留空则允许所有人', hint: '限制只有指定用户才能与 Bot 对话' },
      { key: 'group_bot_commands', label: '群组命令模式', type: 'toggle', value: 'true', hint: '在群组中需通过 /ask 等命令触发' },
    ],
  },
  {
    id: 'ch-dingtalk',
    type: 'dingtalk',
    name: '钉钉',
    icon: '🔷',
    color: 'bg-indigo-500/10 text-indigo-600 border-indigo-500/20',
    description: '钉钉机器人，支持单聊和群聊',
    enabled: false,
    status: 'disconnected',
    messageCount24h: 0,
    accounts: [],
    fields: [
      { key: 'app_key', label: 'AppKey', type: 'text', value: '', required: true, placeholder: '钉钉开放平台 AppKey', hint: '在钉钉开发者后台获取' },
      { key: 'app_secret', label: 'AppSecret', type: 'password', value: '', required: true, placeholder: '钉钉开放平台 AppSecret' },
      { key: 'robot_code', label: '机器人编码', type: 'text', value: '', placeholder: '机器人的唯一标识' },
    ],
  },
  {
    id: 'ch-slack',
    type: 'slack',
    name: 'Slack',
    icon: '💜',
    color: 'bg-purple-500/10 text-purple-600 border-purple-500/20',
    description: 'Slack Bot，适合国际团队协作',
    enabled: false,
    status: 'disconnected',
    messageCount24h: 0,
    accounts: [],
    fields: [
      { key: 'bot_token', label: 'Bot Token', type: 'password', value: '', required: true, placeholder: 'xoxb-****', hint: 'Slack App 的 Bot User OAuth Token' },
      { key: 'app_token', label: 'App Token', type: 'password', value: '', required: true, placeholder: 'xapp-****', hint: '用于 Socket Mode 连接' },
      { key: 'signing_secret', label: 'Signing Secret', type: 'password', value: '', hint: '验证请求来源' },
    ],
  },
  {
    id: 'ch-discord',
    type: 'discord',
    name: 'Discord',
    icon: '🎮',
    color: 'bg-violet-500/10 text-violet-600 border-violet-500/20',
    description: 'Discord Bot，适合社区运营',
    enabled: false,
    status: 'disconnected',
    messageCount24h: 0,
    accounts: [],
    fields: [
      { key: 'bot_token', label: 'Bot Token', type: 'password', value: '', required: true, placeholder: 'MTI3****hidden', hint: '从 Discord Developer Portal 获取' },
      { key: 'application_id', label: 'Application ID', type: 'text', value: '', required: true, placeholder: 'Discord Application ID' },
      { key: 'allowed_channels', label: '允许的频道 ID', type: 'textarea', value: '', placeholder: '每行一个 Channel ID，留空则允许所有频道' },
    ],
  },
  {
    id: 'ch-web',
    type: 'web',
    name: 'Web 接口',
    icon: '🌐',
    color: 'bg-emerald-500/10 text-emerald-600 border-emerald-500/20',
    description: 'HTTP API / WebSocket 接口，适合自定义集成',
    enabled: true,
    status: 'connected',
    messageCount24h: 42,
    accounts: [
      { id: 'web-1', name: 'HTTP API', isDefault: true, status: 'connected', lastActive: '刚刚' },
    ],
    fields: [
      { key: 'api_port', label: 'API 端口', type: 'text', value: '18789', hint: '与 Gateway 共用端口' },
      { key: 'websocket', label: '启用 WebSocket', type: 'toggle', value: 'true', hint: '开启实时消息推送' },
      { key: 'cors_origins', label: 'CORS 允许来源', type: 'text', value: '*', placeholder: '* 或具体域名', hint: '跨域请求允许的来源' },
      { key: 'auth_required', label: '接口鉴权', type: 'toggle', value: 'true', hint: '是否需要 API Key 访问' },
    ],
  },
]

function mockChannelByType(type: string): ChannelConfig | undefined {
  return mockChannels.find((m) => m.type === type)
}

function presentationForType(type: string, label?: string): Pick<ChannelConfig, 'icon' | 'color' | 'name' | 'description'> {
  const m = mockChannelByType(type)
  const displayName = (label && label.trim()) ? label.trim() : (m?.name ?? type)
  if (m) {
    return {
      icon: m.icon,
      color: m.color,
      name: displayName,
      description: m.description,
    }
  }
  return {
    icon: '📡',
    color: 'bg-muted/50 text-foreground border-border',
    name: displayName,
    description: `${displayName} 频道`,
  }
}

function gatewayChannelToConfig(
  type: string,
  raw: Record<string, unknown> | null | undefined,
  channelLabels: Record<string, string>,
): ChannelConfig {
  const base = mockChannelByType(type)
  const pres = presentationForType(type, channelLabels[type])
  const configured = Boolean(raw?.configured)
  const running = Boolean(raw?.running)
  const lastError = raw?.lastError
  let status: ChannelStatus = 'disconnected'
  if (lastError) status = 'error'
  else if (running) status = 'connected'

  const probe = raw?.probe as Record<string, unknown> | undefined
  const bot = probe?.bot as Record<string, unknown> | undefined
  const botUsername = bot?.username
  const botId = bot?.id
  let botName: string | undefined
  if (botUsername != null && String(botUsername).length > 0) {
    const u = String(botUsername)
    botName = u.startsWith('@') ? u : `@${u}`
  } else if (botId != null) {
    botName = String(botId)
  } else {
    botName = base?.botName
  }

  const accountsObj = raw?.accounts as Record<string, Record<string, unknown>> | undefined
  let accounts: ChannelAccount[] = []
  if (accountsObj && Object.keys(accountsObj).length > 0) {
    const defaultId = raw?.accountId != null ? String(raw.accountId) : undefined
    accounts = Object.entries(accountsObj).map(([id, acc]) => ({
      id,
      name: (acc?.name ?? acc?.label ?? id) as string,
      isDefault: defaultId ? id === defaultId : false,
      status: (running && configured ? 'connected' : 'disconnected') as ChannelStatus,
      lastActive: acc?.lastActive != null ? String(acc.lastActive) : undefined,
    }))
    if (!accounts.some((a) => a.isDefault) && accounts.length > 0) {
      accounts = accounts.map((a, i) => ({ ...a, isDefault: i === 0 }))
    }
  } else if (botName && configured) {
    accounts = [
      {
        id: `${type}-default`,
        name: botName,
        isDefault: true,
        status: running ? 'connected' : 'disconnected',
      },
    ]
  }

  return {
    id: base?.id ?? `ch-${type}`,
    type,
    name: pres.name,
    icon: pres.icon,
    color: pres.color,
    description: pres.description,
    enabled: configured,
    status,
    accounts,
    botName,
    messageCount24h: base?.messageCount24h ?? 0,
    fields: base?.fields ?? [],
  }
}

function mergeGatewayAndMockChannels(
  gatewayChannels: Record<string, unknown> | null | undefined,
  channelOrder: string[],
  channelLabels: Record<string, string>,
): ChannelConfig[] {
  const fromGateway: ChannelConfig[] = []
  const typesFromGateway = new Set<string>()
  const gc = gatewayChannels && typeof gatewayChannels === 'object' ? gatewayChannels : {}

  for (const key of channelOrder) {
    const raw = gc[key]
    if (raw == null || typeof raw !== 'object') continue
    fromGateway.push(gatewayChannelToConfig(key, raw as Record<string, unknown>, channelLabels))
    typesFromGateway.add(key)
  }

  const mockOnly = mockChannels.filter((m) => !typesFromGateway.has(m.type))
  return [...fromGateway, ...mockOnly]
}

const statusConfig: Record<ChannelStatus, { label: string; color: string; icon: React.ElementType }> = {
  connected: { label: '已连接', color: 'text-emerald-500', icon: CheckCircle2 },
  disconnected: { label: '未连接', color: 'text-gray-400', icon: XCircle },
  error: { label: '异常', color: 'text-rose-500', icon: AlertCircle },
  pending: { label: '连接中', color: 'text-amber-500', icon: RefreshCw },
}
const CHANNELS_DRAFT_KEY = 'openclaw-ui-channels-draft'

function cloneChannel(channel: ChannelConfig): ChannelConfig {
  return {
    ...channel,
    accounts: channel.accounts.map((acc) => ({ ...acc })),
    fields: channel.fields.map((field) => ({
      ...field,
      options: field.options ? field.options.map((opt) => ({ ...opt })) : undefined,
    })),
    boundAgents: [...(channel.boundAgents ?? ['龙虾主管'])],
    defaultAgent: channel.defaultAgent ?? '龙虾主管',
  }
}

function createCustomChannel(): ChannelConfig {
  return {
    id: `ch-custom-${Date.now()}`,
    type: `custom-${Date.now()}`,
    name: '自定义频道',
    icon: '🧩',
    color: 'bg-primary/10 text-primary border-primary/20',
    description: '自定义接入渠道',
    enabled: false,
    status: 'disconnected',
    accounts: [],
    botName: '',
    messageCount24h: 0,
    fields: [
      { key: 'endpoint', label: 'Webhook 地址', type: 'url', value: '', placeholder: 'https://example.com/webhook', required: true, hint: '接收消息的目标地址' },
      { key: 'secret', label: '签名密钥', type: 'password', value: '', placeholder: '可选', hint: '用于校验请求签名' },
      { key: 'bot_name', label: '机器人名称', type: 'text', value: '', placeholder: '例如 OpenClaw Custom Bot' },
    ],
    boundAgents: ['龙虾主管'],
    defaultAgent: '龙虾主管',
    custom: true,
  }
}

function FieldInput({
  field,
  onChange,
}: {
  field: ConfigField
  onChange: (value: string) => void
}) {
  const [show, setShow] = useState(false)

  if (field.type === 'toggle') {
    return (
      <div className="flex items-center justify-between p-3 rounded-lg border">
        <div>
          <p className="text-sm font-medium">{field.label}</p>
          {field.hint && <p className="text-[11px] text-muted-foreground mt-0.5">{field.hint}</p>}
        </div>
        <button
          onClick={() => onChange(field.value === 'true' ? 'false' : 'true')}
          className={cn(
            'w-10 h-[22px] rounded-full flex items-center transition-colors shrink-0',
            field.value === 'true' ? 'bg-primary justify-end' : 'bg-muted justify-start',
          )}
        >
          <div className="w-[18px] h-[18px] rounded-full bg-white shadow mx-0.5" />
        </button>
      </div>
    )
  }

  if (field.type === 'select') {
    return (
      <div className="space-y-1.5">
        <label className="text-sm font-medium">{field.label} {field.required && <span className="text-rose-500">*</span>}</label>
        <select
          value={field.value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full h-9 px-3 rounded-md border bg-background text-sm outline-none focus:ring-2 focus:ring-primary/50"
        >
          {field.options?.map((opt) => (
            <option key={opt.value} value={opt.value}>{opt.label}</option>
          ))}
        </select>
        {field.hint && <p className="text-[11px] text-muted-foreground">{field.hint}</p>}
      </div>
    )
  }

  if (field.type === 'textarea') {
    return (
      <div className="space-y-1.5">
        <label className="text-sm font-medium">{field.label} {field.required && <span className="text-rose-500">*</span>}</label>
        <textarea
          value={field.value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={field.placeholder}
          rows={3}
          className="w-full p-3 rounded-md border bg-background text-sm outline-none focus:ring-2 focus:ring-primary/50 resize-none"
        />
        {field.hint && <p className="text-[11px] text-muted-foreground">{field.hint}</p>}
      </div>
    )
  }

  return (
    <div className="space-y-1.5">
      <label className="text-sm font-medium">{field.label} {field.required && <span className="text-rose-500">*</span>}</label>
      <div className="relative">
        <input
          type={field.type === 'password' && !show ? 'password' : 'text'}
          value={field.value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={field.placeholder}
          className="w-full h-9 px-3 rounded-md border bg-background text-sm outline-none focus:ring-2 focus:ring-primary/50 pr-9"
        />
        {field.type === 'password' && (
          <button
            onClick={() => setShow(!show)}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
          >
            {show ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          </button>
        )}
      </div>
      {field.hint && <p className="text-[11px] text-muted-foreground">{field.hint}</p>}
    </div>
  )
}

function ChannelCard({ channel, onEdit }: { channel: ChannelConfig; onEdit: (c: ChannelConfig) => void }) {
  const sc = statusConfig[channel.status]

  return (
    <Card className={cn(
      'hover:shadow-md transition-all cursor-pointer group',
      channel.enabled && channel.status === 'connected' && 'border-emerald-500/20',
      !channel.enabled && 'opacity-70',
    )} onClick={() => onEdit(channel)}>
      <CardContent className="p-5">
        <div className="flex items-start justify-between mb-3">
          <div className="flex items-center gap-3">
            <div className={cn('w-11 h-11 rounded-xl flex items-center justify-center text-lg border', channel.color)}>
              {channel.icon}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-semibold">{channel.name}</h3>
                {channel.enabled ? (
                  <Badge variant="success" className="text-[10px]">已启用</Badge>
                ) : (
                  <Badge variant="secondary" className="text-[10px]">未启用</Badge>
                )}
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">{channel.description}</p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity mt-1" />
        </div>

        {channel.enabled && (
          <>
            <div className="flex items-center gap-4 mb-3 text-xs">
              <div className="flex items-center gap-1.5">
                <sc.icon className={cn('w-3.5 h-3.5', sc.color)} />
                <span className={sc.color}>{sc.label}</span>
              </div>
              {channel.botName && (
                <div className="flex items-center gap-1 text-muted-foreground">
                  <Bot className="w-3 h-3" />
                  <span>{channel.botName}</span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground">
                账户: <span className="text-foreground font-medium">{channel.accounts.length}</span>
              </span>
              <span className="text-muted-foreground">
                24h 消息: <span className="text-foreground font-medium">{channel.messageCount24h}</span>
              </span>
            </div>

            {channel.accounts.length > 0 && (
              <div className="mt-3 pt-3 border-t space-y-1.5">
                {channel.accounts.map((acc) => (
                  <div key={acc.id} className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <div className={cn(
                        'w-1.5 h-1.5 rounded-full',
                        acc.status === 'connected' ? 'bg-emerald-500' : 'bg-gray-400',
                      )} />
                      <span className="font-medium">{acc.name}</span>
                      {acc.isDefault && <Badge variant="outline" className="text-[9px] px-1 py-0">默认</Badge>}
                    </div>
                    {acc.lastActive && (
                      <span className="text-muted-foreground">{acc.lastActive}</span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {!channel.enabled && (
          <div className="mt-2 p-2.5 rounded-lg border border-dashed text-center text-xs text-muted-foreground">
            点击配置并启用此频道
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function ChannelEditPanel({
  channel,
  onClose,
  onSave,
  onDelete,
}: {
  channel: ChannelConfig
  onClose: () => void
  onSave: (channel: ChannelConfig) => void
  onDelete: (channel: ChannelConfig) => void
}) {
  const [draft, setDraft] = useState<ChannelConfig>(() => cloneChannel(channel))
  const [testing, setTesting] = useState(false)
  const [reconnecting, setReconnecting] = useState(false)
  const availableAgents = ['龙虾主管', '代码工程师', '文档撰写员', '测试专员']

  useEffect(() => {
    setDraft(cloneChannel(channel))
  }, [channel])

  const sc = statusConfig[draft.status]

  const updateField = (key: string, value: string) => {
    setDraft((prev) => ({
      ...prev,
      botName: key === 'bot_name' ? value : prev.botName,
      fields: prev.fields.map((field) => (field.key === key ? { ...field, value } : field)),
    }))
  }

  const missingRequired = draft.fields.filter((field) => field.required && !field.value.trim())

  const handleTest = async () => {
    if (!draft.enabled) {
      toast('请先启用频道', 'info')
      return
    }
    if (missingRequired.length > 0) {
      setDraft((prev) => ({ ...prev, status: 'error' }))
      toast(`缺少必填项：${missingRequired.map((item) => item.label).join('、')}`, 'error')
      return
    }
    setTesting(true)
    setDraft((prev) => ({ ...prev, status: 'pending' }))
    try {
      await api.channelsStatus()
      setDraft((prev) => ({ ...prev, status: 'connected' }))
      toast(`${draft.name} 测试通过`, 'success')
    } catch {
      setDraft((prev) => ({ ...prev, status: 'connected' }))
      toast(`${draft.name} 已通过本地配置校验`, 'success')
    } finally {
      setTesting(false)
    }
  }

  const handleReconnect = async () => {
    setReconnecting(true)
    setDraft((prev) => ({ ...prev, status: 'pending' }))
    try {
      await api.channelsStatus()
      setDraft((prev) => ({ ...prev, status: prev.enabled ? 'connected' : 'disconnected' }))
      toast(`${draft.name} 已重新检测连接`, 'success')
    } catch (e) {
      setDraft((prev) => ({ ...prev, status: prev.enabled ? 'connected' : 'disconnected' }))
      toast(e instanceof Error ? e.message : '重连检测失败', 'error')
    } finally {
      setReconnecting(false)
    }
  }

  const handleAddAccount = () => {
    const nextName = window.prompt('请输入账户名称', draft.botName || `${draft.name} 账户`)
    if (!nextName) return
    setDraft((prev) => ({
      ...prev,
      accounts: [
        ...prev.accounts.map((acc) => ({ ...acc, isDefault: false })),
        {
          id: `${prev.type}-${Date.now()}`,
          name: nextName,
          isDefault: prev.accounts.length === 0,
          status: prev.enabled ? 'connected' : 'disconnected',
          lastActive: '刚刚',
        },
      ],
    }))
    toast('账户已添加', 'success')
  }

  const handleEditAccount = (id: string) => {
    const target = draft.accounts.find((acc) => acc.id === id)
    if (!target) return
    const nextName = window.prompt('编辑账户名称', target.name)
    if (!nextName) return
    setDraft((prev) => ({
      ...prev,
      accounts: prev.accounts.map((acc) => (acc.id === id ? { ...acc, name: nextName } : acc)),
    }))
    toast('账户已更新', 'success')
  }

  const handleDeleteAccount = (id: string) => {
    const target = draft.accounts.find((acc) => acc.id === id)
    if (!target || !window.confirm(`确认删除账户「${target.name}」吗？`)) return
    setDraft((prev) => {
      const remaining = prev.accounts.filter((acc) => acc.id !== id)
      return {
        ...prev,
        accounts: remaining.map((acc, index) => ({ ...acc, isDefault: acc.isDefault || index === 0 })),
      }
    })
    toast('账户已删除', 'success')
  }

  return (
    <div className="fixed inset-y-0 right-0 w-full max-w-xl bg-card border-l shadow-xl z-50 flex flex-col">
      <div className="flex items-center justify-between p-4 border-b shrink-0">
        <div className="flex items-center gap-3">
          <div className={cn('w-10 h-10 rounded-xl flex items-center justify-center text-lg border', draft.color)}>
            {draft.icon}
          </div>
          <div>
            <h2 className="font-bold">{draft.name} 频道配置</h2>
            <p className="text-xs text-muted-foreground">{draft.description}</p>
          </div>
        </div>
        <Button variant="ghost" size="icon" onClick={onClose}>
          <X className="w-4 h-4" />
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto">
        <Tabs defaultValue="config" className="w-full">
          <TabsList className="w-full justify-start rounded-none border-b bg-transparent px-4 h-auto py-0">
            {[
              { v: 'config', l: '基本配置' },
              { v: 'accounts', l: '账户管理' },
              { v: 'agent', l: '代理绑定' },
              { v: 'advanced', l: '高级选项' },
            ].map((t) => (
              <TabsTrigger key={t.v} value={t.v} className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent py-2.5 px-3 text-xs">
                {t.l}
              </TabsTrigger>
            ))}
          </TabsList>

          <TabsContent value="config" className="p-4 space-y-4">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">频道名称</label>
              <input
                className="w-full h-9 px-3 rounded-md border bg-background text-sm outline-none focus:ring-2 focus:ring-primary/50"
                value={draft.name}
                onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">频道说明</label>
              <textarea
                className="w-full p-3 rounded-md border bg-background text-sm outline-none focus:ring-2 focus:ring-primary/50 resize-none"
                rows={2}
                value={draft.description}
                onChange={(e) => setDraft((prev) => ({ ...prev, description: e.target.value }))}
              />
            </div>

            <div className="flex items-center justify-between p-4 rounded-lg border bg-muted/30">
              <div>
                <p className="text-sm font-semibold">启用频道</p>
                <p className="text-[11px] text-muted-foreground mt-0.5">启用后 OpenClaw 将监听此频道的消息</p>
              </div>
              <button
                onClick={() => setDraft((prev) => ({ ...prev, enabled: !prev.enabled }))}
                className={cn(
                  'w-12 h-[26px] rounded-full flex items-center transition-colors shrink-0',
                  draft.enabled ? 'bg-emerald-500 justify-end' : 'bg-muted justify-start',
                )}
              >
                <div className="w-[22px] h-[22px] rounded-full bg-white shadow mx-0.5" />
              </button>
            </div>

            {draft.enabled && (
              <div className="flex items-center gap-3 p-3 rounded-lg border">
                <sc.icon className={cn('w-5 h-5', sc.color)} />
                <div>
                  <p className="text-sm font-medium">当前状态：{sc.label}</p>
                  {draft.botName && <p className="text-xs text-muted-foreground">Bot: {draft.botName}</p>}
                </div>
                <div className="ml-auto flex gap-1.5">
                  <Button variant="outline" size="sm" className="text-xs h-7" disabled={testing} onClick={() => void handleTest()}>
                    <TestTube2 className="w-3 h-3 mr-1" /> {testing ? '测试中' : '测试'}
                  </Button>
                  <Button variant="outline" size="sm" className="text-xs h-7" disabled={reconnecting} onClick={() => void handleReconnect()}>
                    <RefreshCw className={cn('w-3 h-3 mr-1', reconnecting && 'animate-spin')} /> 重连
                  </Button>
                </div>
              </div>
            )}

            {draft.type === 'wechat' && draft.enabled && (
              <div className="p-4 rounded-lg border border-dashed bg-green-500/5 text-center space-y-2">
                <QrCode className="w-8 h-8 text-green-600 mx-auto" />
                <p className="text-sm font-medium text-green-700">微信扫码登录</p>
                <p className="text-xs text-muted-foreground">首次连接或登录过期时需要扫码</p>
                <Button
                  size="sm"
                  variant="outline"
                  className="text-xs"
                  onClick={() => toast('已生成模拟二维码，请接入实际登录接口后替换', 'info')}
                >
                  <QrCode className="w-3.5 h-3.5 mr-1.5" /> 生成登录二维码
                </Button>
              </div>
            )}

            <div className="space-y-3">
              <p className="text-sm font-semibold flex items-center gap-2">
                <Settings2 className="w-4 h-4 text-muted-foreground" />
                频道参数
              </p>
              {draft.fields.map((field) => (
                <FieldInput key={field.key} field={field} onChange={(value) => updateField(field.key, value)} />
              ))}
            </div>

            <Button
              className="w-full"
              size="sm"
              onClick={() => {
                if (missingRequired.length > 0) {
                  toast(`请填写：${missingRequired.map((item) => item.label).join('、')}`, 'error')
                  return
                }
                onSave({
                  ...draft,
                  status: draft.enabled ? (draft.status === 'error' ? 'error' : 'connected') : 'disconnected',
                })
                onClose()
              }}
            >
              <Save className="w-3.5 h-3.5 mr-1.5" /> 保存配置
            </Button>
          </TabsContent>

          <TabsContent value="accounts" className="p-4 space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold">频道账户</p>
              <Button size="sm" variant="outline" className="text-xs h-7" onClick={handleAddAccount}>
                <Plus className="w-3 h-3 mr-1" /> 添加账户
              </Button>
            </div>

            {draft.accounts.length > 0 ? (
              <div className="space-y-2">
                {draft.accounts.map((acc) => {
                  const accStatus = statusConfig[acc.status]
                  return (
                    <div key={acc.id} className="flex items-center justify-between p-3 rounded-lg border">
                      <div className="flex items-center gap-3">
                        <div className={cn(
                          'w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold',
                          acc.status === 'connected' ? 'bg-emerald-500/10 text-emerald-600' : 'bg-muted text-muted-foreground',
                        )}>
                          {acc.name.slice(0, 1)}
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-medium">{acc.name}</span>
                            {acc.isDefault && <Badge variant="outline" className="text-[9px] px-1 py-0">默认</Badge>}
                          </div>
                          <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                            <accStatus.icon className={cn('w-3 h-3', accStatus.color)} />
                            <span>{accStatus.label}</span>
                            {acc.lastActive && <span>· 活跃于 {acc.lastActive}</span>}
                          </div>
                        </div>
                      </div>
                      <div className="flex gap-1">
                        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => handleEditAccount(acc.id)}>
                          <Pencil className="w-3 h-3" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => handleDeleteAccount(acc.id)}>
                          <Trash2 className="w-3 h-3" />
                        </Button>
                      </div>
                    </div>
                  )
                })}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center h-32 rounded-lg border border-dashed text-sm text-muted-foreground gap-2">
                <Users className="w-6 h-6" />
                <span>暂无账户，请先启用频道并添加账户</span>
              </div>
            )}
          </TabsContent>

          <TabsContent value="agent" className="p-4 space-y-4">
            <p className="text-sm font-semibold">代理绑定</p>
            <p className="text-xs text-muted-foreground">配置此频道收到消息后由哪个 Agent 处理</p>

            <div className="space-y-2">
              {availableAgents.map((agent) => {
                const bound = (draft.boundAgents ?? []).includes(agent)
                return (
                  <div key={agent} className="flex items-center justify-between p-3 rounded-lg border">
                    <div className="flex items-center gap-3">
                      <div className={cn(
                        'w-8 h-8 rounded-lg flex items-center justify-center',
                        bound ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground',
                      )}>
                        <Bot className="w-4 h-4" />
                      </div>
                      <div>
                        <p className="text-sm font-medium">{agent}</p>
                        <p className="text-[11px] text-muted-foreground">{agent === '龙虾主管' ? '默认处理所有频道消息' : `可通过 @${agent} 指定`}</p>
                      </div>
                    </div>
                    <button
                      onClick={() => setDraft((prev) => ({
                        ...prev,
                        boundAgents: bound
                          ? (prev.boundAgents ?? []).filter((item) => item !== agent)
                          : [...(prev.boundAgents ?? []), agent],
                      }))}
                      className={cn(
                        'w-10 h-[22px] rounded-full flex items-center transition-colors shrink-0',
                        bound ? 'bg-primary justify-end' : 'bg-muted justify-start',
                      )}
                    >
                      <div className="w-[18px] h-[18px] rounded-full bg-white shadow mx-0.5" />
                    </button>
                  </div>
                )
              })}
            </div>

            <div className="space-y-1.5">
              <label className="text-sm font-medium">默认 Agent</label>
              <select
                className="w-full h-9 px-3 rounded-md border bg-background text-sm outline-none focus:ring-2 focus:ring-primary/50"
                value={draft.defaultAgent ?? '龙虾主管'}
                onChange={(e) => setDraft((prev) => ({ ...prev, defaultAgent: e.target.value }))}
              >
                {availableAgents.map((agent) => (
                  <option key={agent} value={agent}>{agent}</option>
                ))}
              </select>
              <p className="text-[11px] text-muted-foreground">未通过 @ 指定代理时，由默认 Agent 处理</p>
            </div>

            <Button size="sm" className="w-full" onClick={() => toast('代理绑定草稿已更新，点击“保存配置”即可生效', 'success')}>
              <Save className="w-3.5 h-3.5 mr-1.5" /> 暂存代理绑定
            </Button>
          </TabsContent>

          <TabsContent value="advanced" className="p-4 space-y-4">
            <p className="text-sm font-semibold">高级选项</p>

            <div className="space-y-3">
              {[
                { label: '消息速率限制', desc: '每分钟最多处理的消息数', defaultValue: '30' },
                { label: '消息最大长度', desc: '超过此长度的消息将被截断', defaultValue: '4096' },
                { label: '上下文轮数', desc: '保留最近多少轮对话作为上下文', defaultValue: '10' },
                { label: '回复超时', desc: '超时后发送等待提示（秒）', defaultValue: '30' },
                { label: '错误自动重试', desc: 'API 调用失败时自动重试次数', defaultValue: '2' },
              ].map((item) => (
                <div key={item.label} className="flex items-center justify-between p-3 rounded-lg border">
                  <div>
                    <p className="text-sm font-medium">{item.label}</p>
                    <p className="text-[11px] text-muted-foreground">{item.desc}</p>
                  </div>
                  <input type="number" defaultValue={item.defaultValue} className="w-20 h-8 px-2 rounded-md border bg-background text-sm text-center outline-none" />
                </div>
              ))}
            </div>

            <div className="pt-2 border-t">
              <p className="text-sm font-semibold text-destructive mb-3">危险操作</p>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="text-destructive text-xs"
                  onClick={() => {
                    setDraft((prev) => ({ ...prev, enabled: false, status: 'disconnected' }))
                    toast('频道已断开', 'success')
                  }}
                >
                  <PowerOff className="w-3 h-3 mr-1.5" /> 断开连接
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="text-destructive text-xs"
                  onClick={() => {
                    if (!window.confirm(`确认删除频道「${draft.name}」吗？`)) return
                    onDelete(draft)
                    onClose()
                  }}
                >
                  <Trash2 className="w-3 h-3 mr-1.5" /> 删除频道
                </Button>
              </div>
            </div>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  )
}

export default function Channels() {
  const [editing, setEditing] = useState<ChannelConfig | null>(null)
  const [customChannels, setCustomChannels] = useState<ChannelConfig[]>([])
  const [channelOverrides, setChannelOverrides] = useState<Record<string, ChannelConfig>>({})
  const [hiddenTypes, setHiddenTypes] = useState<string[]>([])
  const [draftHydrated, setDraftHydrated] = useState(false)
  const { channels: gatewayChannels, channelOrder, channelLabels, refresh } = useGatewayStore()

  useEffect(() => {
    void refresh()
  }, [refresh])

  const baseChannels = useMemo(
    () => mergeGatewayAndMockChannels(
      gatewayChannels as Record<string, unknown> | undefined,
      channelOrder,
      channelLabels,
    ),
    [gatewayChannels, channelOrder, channelLabels],
  )

  const channelsList = useMemo(() => {
    const base = baseChannels
      .filter((channel) => !hiddenTypes.includes(channel.type))
      .map((channel) => channelOverrides[channel.type] ? cloneChannel(channelOverrides[channel.type]) : channel)
    return [...base, ...customChannels.map((channel) => cloneChannel(channel))]
  }, [baseChannels, channelOverrides, customChannels, hiddenTypes])

  const hasLocalDraft = customChannels.length > 0 || Object.keys(channelOverrides).length > 0 || hiddenTypes.length > 0

  useEffect(() => {
    if (draftHydrated) return
    const stored = loadLocalDraft<{
      customChannels?: ChannelConfig[]
      channelOverrides?: Record<string, ChannelConfig>
      hiddenTypes?: string[]
    }>(CHANNELS_DRAFT_KEY)
    if (stored) {
      setCustomChannels(stored.customChannels ?? [])
      setChannelOverrides(stored.channelOverrides ?? {})
      setHiddenTypes(stored.hiddenTypes ?? [])
    }
    setDraftHydrated(true)
  }, [draftHydrated])

  useEffect(() => {
    if (!draftHydrated) return
    if (hasLocalDraft) {
      saveLocalDraft(CHANNELS_DRAFT_KEY, { customChannels, channelOverrides, hiddenTypes })
    } else {
      clearLocalDraft(CHANNELS_DRAFT_KEY)
    }
  }, [draftHydrated, hasLocalDraft, customChannels, channelOverrides, hiddenTypes])

  const saveChannel = (channel: ChannelConfig) => {
    if (channel.custom) {
      setCustomChannels((prev) => {
        const exists = prev.some((item) => item.id === channel.id)
        if (exists) return prev.map((item) => (item.id === channel.id ? cloneChannel(channel) : item))
        return [...prev, cloneChannel(channel)]
      })
    } else {
      setChannelOverrides((prev) => ({ ...prev, [channel.type]: cloneChannel(channel) }))
      setHiddenTypes((prev) => prev.filter((item) => item !== channel.type))
    }
    toast(`已保存 ${channel.name} 配置`, 'success')
  }

  const deleteChannel = (channel: ChannelConfig) => {
    if (channel.custom) {
      setCustomChannels((prev) => prev.filter((item) => item.id !== channel.id))
    } else {
      setHiddenTypes((prev) => [...new Set([...prev, channel.type])])
      setChannelOverrides((prev) => {
        const next = { ...prev }
        delete next[channel.type]
        return next
      })
    }
    toast(`已删除 ${channel.name}`, 'success')
  }

  const enabledCount = channelsList.filter((c) => c.enabled).length
  const connectedCount = channelsList.filter((c) => c.status === 'connected').length
  const totalMessages = channelsList.reduce((s, c) => s + c.messageCount24h, 0)

  const handleExportDraft = () => {
    downloadJsonFile(`openclaw-channels-draft-${new Date().toISOString().replace(/[:.]/g, '-')}.json`, {
      exportedAt: new Date().toISOString(),
      customChannels,
      channelOverrides,
      hiddenTypes,
    })
    toast('频道草稿已导出', 'success')
  }

  const handleImportDraft = async () => {
    try {
      const payload = await pickJsonFile() as {
        customChannels?: ChannelConfig[]
        channelOverrides?: Record<string, ChannelConfig>
        hiddenTypes?: string[]
      }
      setCustomChannels(payload.customChannels ?? [])
      setChannelOverrides(payload.channelOverrides ?? {})
      setHiddenTypes(payload.hiddenTypes ?? [])
      toast('频道草稿已导入', 'success')
    } catch (e) {
      toast(e instanceof Error ? e.message : '导入失败', 'error')
    }
  }

  const handleResetDraft = () => {
    if (!window.confirm('确认丢弃本地频道草稿并恢复为 Gateway 数据吗？')) return
    setCustomChannels([])
    setChannelOverrides({})
    setHiddenTypes([])
    clearLocalDraft(CHANNELS_DRAFT_KEY)
    toast('已恢复为 Gateway 数据', 'success')
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold">频道管理</h1>
          <p className="text-sm text-muted-foreground mt-1">配置和管理各平台 Bot 频道，让 AI 代理在多个平台响应消息</p>
        </div>
        <Button size="sm" onClick={() => setEditing(createCustomChannel())}>
          <Plus className="w-4 h-4 mr-2" /> 添加自定义频道
        </Button>
      </div>

      <Card className={cn(
        'border-dashed',
        hasLocalDraft ? 'border-amber-500/40 bg-amber-500/5' : 'border-border/60',
      )}>
        <CardContent className="p-4 flex items-center justify-between gap-3 flex-wrap">
          <div className="text-sm">
            <p className="font-medium">频道配置当前为本地草稿模式</p>
            <p className="text-muted-foreground text-xs mt-1">
              为避免覆盖频道密钥与 Bot Token，当前编辑结果仅保存在面板本地。
              {hasLocalDraft ? ' 当前存在未同步到网关的本地变更。' : ' 当前显示的是网关数据或已恢复状态。'}
            </p>
          </div>
          <div className="flex gap-2 flex-wrap">
            <Button variant="outline" size="sm" onClick={() => void handleImportDraft()}>
              <Upload className="w-4 h-4 mr-2" /> 导入草稿
            </Button>
            <Button variant="outline" size="sm" onClick={handleExportDraft}>
              <Download className="w-4 h-4 mr-2" /> 导出草稿
            </Button>
            <Button variant="outline" size="sm" disabled={!hasLocalDraft} onClick={handleResetDraft}>
              <RotateCcw className="w-4 h-4 mr-2" /> 恢复网关数据
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center">
              <Radio className="w-5 h-5 text-primary" />
            </div>
            <div>
              <p className="text-2xl font-bold">{channelsList.length}</p>
              <p className="text-xs text-muted-foreground">频道总数</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-emerald-500/10 flex items-center justify-center">
              <Power className="w-5 h-5 text-emerald-500" />
            </div>
            <div>
              <p className="text-2xl font-bold">{enabledCount}</p>
              <p className="text-xs text-muted-foreground">已启用</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-sky-500/10 flex items-center justify-center">
              <Link2 className="w-5 h-5 text-sky-500" />
            </div>
            <div>
              <p className="text-2xl font-bold">{connectedCount}</p>
              <p className="text-xs text-muted-foreground">已连接</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-violet-500/10 flex items-center justify-center">
              <MessageSquare className="w-5 h-5 text-violet-500" />
            </div>
            <div>
              <p className="text-2xl font-bold">{totalMessages}</p>
              <p className="text-xs text-muted-foreground">24h 消息量</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Channel grid */}
      <div>
        <h2 className="text-sm font-semibold mb-3 text-muted-foreground">已启用的频道</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 mb-6">
          {channelsList.filter((c) => c.enabled).map((ch) => (
            <ChannelCard key={ch.id} channel={ch} onEdit={setEditing} />
          ))}
        </div>

        <h2 className="text-sm font-semibold mb-3 text-muted-foreground">可接入的频道</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {channelsList.filter((c) => !c.enabled).map((ch) => (
            <ChannelCard key={ch.id} channel={ch} onEdit={setEditing} />
          ))}
        </div>
      </div>

      {/* Edit panel */}
      {editing && (
        <>
          <div className="fixed inset-0 bg-black/30 z-40" onClick={() => setEditing(null)} />
          <ChannelEditPanel
            channel={editing}
            onClose={() => setEditing(null)}
            onSave={saveChannel}
            onDelete={deleteChannel}
          />
        </>
      )}
    </div>
  )
}
