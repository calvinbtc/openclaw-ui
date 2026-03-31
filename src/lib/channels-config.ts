export type ChannelStatus = 'connected' | 'disconnected' | 'error' | 'pending'

export interface ChannelAccount {
  id: string
  name: string
  isDefault: boolean
  status: ChannelStatus
  lastActive?: string
}

export interface ConfigField {
  key: string
  label: string
  type: 'text' | 'password' | 'url' | 'textarea' | 'select' | 'toggle'
  value: string
  placeholder?: string
  hint?: string
  options?: { label: string; value: string }[]
  required?: boolean
}

export interface ChannelConfig {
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
  template?: boolean
}

export interface ChannelDraftCheck {
  errors: string[]
  warnings: string[]
  changes: string[]
  summary: string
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

/** 与列表页 gatewayChannelToConfig 的 status 规则一致，供探测后写回侧栏状态 */
export function deriveChannelStatusFromGatewayRaw(
  raw: Record<string, unknown> | null | undefined,
): ChannelStatus {
  if (!raw || typeof raw !== 'object') return 'disconnected'
  if (raw.lastError) return 'error'
  if (raw.running) return 'connected'
  return 'disconnected'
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
  const status = deriveChannelStatusFromGatewayRaw(raw as Record<string, unknown>)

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

export function mergeGatewayAndMockChannels(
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

  const mockOnly = mockChannels
    .filter((m) => !typesFromGateway.has(m.type))
    .map((channel) => ({ ...cloneChannel(channel), template: true }))
  return [...fromGateway, ...mockOnly]
}

export function cloneChannel(channel: ChannelConfig): ChannelConfig {
  return {
    ...channel,
    accounts: channel.accounts.map((acc) => ({ ...acc })),
    fields: channel.fields.map((field) => ({
      ...field,
      options: field.options ? field.options.map((opt) => ({ ...opt })) : undefined,
    })),
    boundAgents: [...(channel.boundAgents ?? ['龙虾主管'])],
    defaultAgent: channel.defaultAgent ?? '龙虾主管',
    template: channel.template ?? false,
  }
}

export function createCustomChannel(): ChannelConfig {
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
    template: false,
  }
}

export function inspectChannelDraft(previous: ChannelConfig | null, next: ChannelConfig): ChannelDraftCheck {
  const errors: string[] = []
  const warnings: string[] = []
  const changes: string[] = []

  if (!next.name.trim()) errors.push('频道名称不能为空')

  const missingRequired = next.fields.filter((field) => field.required && !field.value.trim())
  if (next.enabled && missingRequired.length > 0) {
    errors.push(`启用频道前需填写：${missingRequired.map((item) => item.label).join('、')}`)
  }

  const invalidUrlFields = next.fields.filter((field) => field.type === 'url' && field.value.trim()).filter((field) => {
    try {
      const parsed = new URL(field.value.trim())
      return !['http:', 'https:'].includes(parsed.protocol)
    } catch {
      return true
    }
  })
  if (invalidUrlFields.length > 0) {
    errors.push(`以下地址不是合法 http/https URL：${invalidUrlFields.map((item) => item.label).join('、')}`)
  }

  if ((next.boundAgents ?? []).length === 0) {
    warnings.push('当前未绑定任何 Agent，频道消息可能无人接手')
  }
  if (next.defaultAgent && !(next.boundAgents ?? []).includes(next.defaultAgent)) {
    warnings.push('默认 Agent 当前不在绑定列表中')
  }
  if (next.type === 'wechat' && next.enabled) {
    warnings.push('面板尚未接入微信扫码登录；请在 Gateway / 官方工具侧完成登录与会话保持')
  }

  if (!previous) {
    changes.push(next.template ? '基于接入模板创建本地频道草稿' : '新增 1 个频道草稿')
  } else {
    if (previous.template && !next.template) changes.push('从接入模板转为可编辑草稿')
    if (previous.name !== next.name) changes.push(`频道名称改为“${next.name || '未命名频道'}”`)
    if (previous.description !== next.description) changes.push('更新频道说明')
    if (previous.enabled !== next.enabled) changes.push(next.enabled ? '启用频道' : '停用频道')
    if (previous.defaultAgent !== next.defaultAgent) changes.push(`默认 Agent 改为 ${next.defaultAgent || '未设置'}`)
    if (JSON.stringify(previous.boundAgents ?? []) !== JSON.stringify(next.boundAgents ?? [])) {
      changes.push(`调整代理绑定（当前 ${(next.boundAgents ?? []).length} 个）`)
    }
    if (previous.accounts.length !== next.accounts.length) {
      changes.push(`账户数量调整为 ${next.accounts.length} 个`)
    }
    const changedFields = next.fields.filter((field) => {
      const prevField = previous.fields.find((item) => item.key === field.key)
      return (prevField?.value ?? '') !== field.value
    })
    if (changedFields.length > 0) {
      changes.push(`更新频道参数：${changedFields.map((field) => field.label).join('、')}`)
    }
  }

  if (changes.length === 0) changes.push('未检测到字段变化，将仅保持当前草稿状态')

  return {
    errors,
    warnings,
    changes,
    summary: changes.join('；'),
  }
}
