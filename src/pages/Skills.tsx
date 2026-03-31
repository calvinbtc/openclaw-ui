import { useCallback, useEffect, useState } from 'react'
import {
  Puzzle, Plus, Search, Download, Trash2, Settings2, ExternalLink, RefreshCw,
  CheckCircle2, XCircle, AlertCircle, FolderOpen, Code2, Globe, FileText,
  Eye, ToggleLeft, ToggleRight, ChevronRight, X, Save, Tag, Clock,
  PackagePlus, Star, Shield, Zap, BookOpen, Wrench,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { Progress } from '@/components/ui/progress'
import { PageStateBanner } from '@/components/PageStateBanner'
import { PanelAuditStrip } from '@/components/PanelAuditStrip'
import { cn } from '@/lib/utils'
import { api } from '@/lib/api'
import { toast } from '@/lib/toast'
import { usePanelPolicyStore } from '@/stores/panel-policy'

type SkillStatus = 'active' | 'disabled' | 'error' | 'updating'
type SkillSource = 'bundled' | 'managed' | 'workspace' | 'extra'

type GatewaySkillRow = {
  name?: string
  skillKey?: string
  description?: string
  version?: string
  author?: string
  source?: string
  bundled?: boolean
  filePath?: string
  baseDir?: string
  emoji?: string
  homepage?: string
  always?: boolean
  disabled?: boolean
  blockedByAllowlist?: boolean
  eligible?: boolean
  requirements?: {
    bins?: string[]
    anyBins?: string[]
    env?: string[]
    config?: string[]
    os?: string[]
  }
  missing?: {
    bins?: string[]
    anyBins?: string[]
    env?: string[]
    config?: string[]
    os?: string[]
  }
  configChecks?: Array<Record<string, unknown>>
  install?: Array<Record<string, unknown>>
}

interface Skill {
  id: string
  name: string
  displayName: string
  description: string
  version: string
  author: string
  status: SkillStatus
  source: SkillSource
  location: string
  category: string
  icon: string
  requiresApiKey: boolean
  apiKeyConfigured: boolean
  apiKeyEnvVar?: string
  enabledAgents: string[]
  lastUsed?: string
  usageCount24h: number
  tags: string[]
}

interface MarketplaceSkill {
  id: string
  name: string
  displayName: string
  description: string
  version: string
  author: string
  stars: number
  downloads: number
  category: string
  icon: string
  installed: boolean
  tags: string[]
}

const mockSkills: Skill[] = [
  {
    id: 'sk-pdf',
    name: 'pdf',
    displayName: 'PDF 文档处理',
    description: '解析和提取 PDF 文件内容，支持文字、表格和图片识别',
    version: '1.2.0',
    author: 'OpenClaw',
    status: 'active',
    source: 'bundled',
    location: '~/.openclaw/skills/pdf',
    category: '文档处理',
    icon: '📄',
    requiresApiKey: false,
    apiKeyConfigured: true,
    enabledAgents: ['龙虾主管', '文档撰写员'],
    lastUsed: '10 分钟前',
    usageCount24h: 23,
    tags: ['文档', 'PDF', '解析'],
  },
  {
    id: 'sk-xlsx',
    name: 'xlsx',
    displayName: 'Excel 表格处理',
    description: '读取和分析 Excel 文件，支持公式计算和数据透视',
    version: '1.1.0',
    author: 'OpenClaw',
    status: 'active',
    source: 'bundled',
    location: '~/.openclaw/skills/xlsx',
    category: '文档处理',
    icon: '📊',
    requiresApiKey: false,
    apiKeyConfigured: true,
    enabledAgents: ['龙虾主管', '调研分析师'],
    lastUsed: '1 小时前',
    usageCount24h: 8,
    tags: ['文档', 'Excel', '数据'],
  },
  {
    id: 'sk-docx',
    name: 'docx',
    displayName: 'Word 文档处理',
    description: '读取和生成 Word 文档，支持格式化和模板填充',
    version: '1.1.0',
    author: 'OpenClaw',
    status: 'active',
    source: 'bundled',
    location: '~/.openclaw/skills/docx',
    category: '文档处理',
    icon: '📝',
    requiresApiKey: false,
    apiKeyConfigured: true,
    enabledAgents: ['文档撰写员'],
    lastUsed: '3 小时前',
    usageCount24h: 5,
    tags: ['文档', 'Word'],
  },
  {
    id: 'sk-pptx',
    name: 'pptx',
    displayName: 'PPT 演示文稿处理',
    description: '读取和生成 PowerPoint 文件，支持幻灯片模板',
    version: '1.0.2',
    author: 'OpenClaw',
    status: 'disabled',
    source: 'bundled',
    location: '~/.openclaw/skills/pptx',
    category: '文档处理',
    icon: '📽️',
    requiresApiKey: false,
    apiKeyConfigured: true,
    enabledAgents: [],
    usageCount24h: 0,
    tags: ['文档', 'PPT'],
  },
  {
    id: 'sk-tavily',
    name: 'tavily-search',
    displayName: 'Tavily 搜索',
    description: '基于 Tavily API 的智能网页搜索，适合获取最新信息和实时数据',
    version: '2.0.1',
    author: 'OpenClaw',
    status: 'active',
    source: 'bundled',
    location: '~/.openclaw/skills/tavily-search',
    category: '搜索',
    icon: '🔍',
    requiresApiKey: true,
    apiKeyConfigured: true,
    apiKeyEnvVar: 'TAVILY_API_KEY',
    enabledAgents: ['龙虾主管', '调研分析师'],
    lastUsed: '5 分钟前',
    usageCount24h: 47,
    tags: ['搜索', '网页', 'API'],
  },
  {
    id: 'sk-brave',
    name: 'brave-web-search',
    displayName: 'Brave 搜索',
    description: '使用 Brave Search API 搜索网页，注重隐私保护',
    version: '1.3.0',
    author: 'OpenClaw',
    status: 'error',
    source: 'bundled',
    location: '~/.openclaw/skills/brave-web-search',
    category: '搜索',
    icon: '🦁',
    requiresApiKey: true,
    apiKeyConfigured: false,
    apiKeyEnvVar: 'BRAVE_SEARCH_API_KEY',
    enabledAgents: [],
    usageCount24h: 0,
    tags: ['搜索', '网页', '隐私'],
  },
  {
    id: 'sk-find',
    name: 'find-skills',
    displayName: 'Skill 发现器',
    description: '在线搜索和发现可用的 OpenClaw Skills，支持关键字匹配',
    version: '1.0.0',
    author: 'OpenClaw',
    status: 'active',
    source: 'bundled',
    location: '~/.openclaw/skills/find-skills',
    category: '系统',
    icon: '🧭',
    requiresApiKey: false,
    apiKeyConfigured: true,
    enabledAgents: ['龙虾主管'],
    lastUsed: '2 天前',
    usageCount24h: 1,
    tags: ['系统', '发现'],
  },
  {
    id: 'sk-self-improve',
    name: 'self-improving-agent',
    displayName: '自我改进代理',
    description: '让 Agent 根据执行结果反思并改进自己的策略和提示词',
    version: '0.8.0',
    author: 'OpenClaw',
    status: 'active',
    source: 'bundled',
    location: '~/.openclaw/skills/self-improving-agent',
    category: '系统',
    icon: '🧠',
    requiresApiKey: false,
    apiKeyConfigured: true,
    enabledAgents: ['龙虾主管'],
    lastUsed: '昨天',
    usageCount24h: 3,
    tags: ['系统', '自我优化', 'Agent'],
  },
  {
    id: 'sk-git',
    name: 'git-operations',
    displayName: 'Git 操作',
    description: '执行 Git 仓库操作：提交、分支、合并、查看历史',
    version: '1.4.0',
    author: '社区',
    status: 'active',
    source: 'managed',
    location: '~/.openclaw/skills/git-operations',
    category: '开发工具',
    icon: '🔀',
    requiresApiKey: false,
    apiKeyConfigured: true,
    enabledAgents: ['代码工程师', '代码审查员'],
    lastUsed: '15 分钟前',
    usageCount24h: 34,
    tags: ['开发', 'Git', '版本控制'],
  },
  {
    id: 'sk-db-query',
    name: 'database-query',
    displayName: '数据库查询',
    description: '连接和查询 MySQL / PostgreSQL / SQLite 数据库',
    version: '1.2.1',
    author: '社区',
    status: 'active',
    source: 'workspace',
    location: './skills/database-query',
    category: '开发工具',
    icon: '🗃️',
    requiresApiKey: false,
    apiKeyConfigured: true,
    enabledAgents: ['代码工程师', '测试专员'],
    lastUsed: '30 分钟前',
    usageCount24h: 12,
    tags: ['开发', '数据库', 'SQL'],
  },
]

const mockMarketplace: MarketplaceSkill[] = [
  { id: 'mp-1', name: 'image-generation', displayName: 'AI 图片生成', description: '调用 DALL-E / Stable Diffusion 生成图片', version: '2.1.0', author: 'OpenClaw', stars: 328, downloads: 4200, category: '多媒体', icon: '🎨', installed: false, tags: ['图片', 'AI', '生成'] },
  { id: 'mp-2', name: 'email-sender', displayName: '邮件发送', description: '通过 SMTP 发送格式化邮件和附件', version: '1.0.3', author: '社区', stars: 156, downloads: 1800, category: '通信', icon: '📧', installed: false, tags: ['邮件', 'SMTP'] },
  { id: 'mp-3', name: 'web-scraper', displayName: '网页采集器', description: '智能提取网页内容，支持动态渲染页面', version: '1.5.0', author: '社区', stars: 245, downloads: 3100, category: '数据采集', icon: '🕸️', installed: false, tags: ['爬虫', '网页', '数据'] },
  { id: 'mp-4', name: 'calendar-scheduler', displayName: '日程管理', description: '读取和管理 Google / Outlook 日历事件', version: '0.9.1', author: '社区', stars: 89, downloads: 670, category: '效率', icon: '📅', installed: false, tags: ['日历', '日程', '效率'] },
  { id: 'mp-5', name: 'code-interpreter', displayName: '代码解释器', description: '安全沙箱中执行 Python / Node.js 代码片段', version: '2.0.0', author: 'OpenClaw', stars: 512, downloads: 8900, category: '开发工具', icon: '⚡', installed: false, tags: ['代码', 'Python', '沙箱'] },
  { id: 'mp-6', name: 'notion-sync', displayName: 'Notion 同步', description: '读写 Notion 页面和数据库', version: '1.1.0', author: '社区', stars: 178, downloads: 2100, category: '效率', icon: '📓', installed: false, tags: ['Notion', '同步', '笔记'] },
]

const statusConfig: Record<SkillStatus, { label: string; color: string; icon: React.ElementType }> = {
  active: { label: '运行中', color: 'text-emerald-500', icon: CheckCircle2 },
  disabled: { label: '已禁用', color: 'text-gray-400', icon: XCircle },
  error: { label: '异常', color: 'text-rose-500', icon: AlertCircle },
  updating: { label: '更新中', color: 'text-amber-500', icon: RefreshCw },
}

const sourceConfig: Record<SkillSource, { label: string; color: string }> = {
  bundled: { label: '内置', color: 'bg-blue-500/10 text-blue-600' },
  managed: { label: '已安装', color: 'bg-violet-500/10 text-violet-600' },
  workspace: { label: '工作区', color: 'bg-amber-500/10 text-amber-600' },
  extra: { label: '扩展目录', color: 'bg-emerald-500/10 text-emerald-600' },
}

const SKILL_MUTATION_SUPPORT = {
  toggleEnabled: false,
  uninstall: false,
  apiKey: false,
  agentBinding: false,
} as const

function formatVersionLabel(version: string): string {
  const text = version.trim()
  if (!text || text === '—') return '未标注'
  return text.startsWith('v') ? text : `v${text}`
}

async function copyText(text: string, successMessage: string) {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      toast(successMessage, 'success')
      return
    }
  } catch {
    // ignore and fall back to info toast
  }
  toast(text, 'info', 5000)
}

function isAbsolutePathLike(value: string): boolean {
  const text = value.trim()
  return /^[A-Za-z]:[\\/]/.test(text) || /^\/(Users|home|var|opt|etc|private|Volumes)\//.test(text)
}

function sanitizePathLike(value: string): string {
  const text = value.trim()
  if (!isAbsolutePathLike(text)) return value
  if (/^\/Users\/[^/]+/.test(text)) {
    return text.replace(/^\/Users\/[^/]+/, '/Users/<redacted>')
  }
  if (/^\/home\/[^/]+/.test(text)) {
    return text.replace(/^\/home\/[^/]+/, '/home/<redacted>')
  }
  if (/^[A-Za-z]:\\Users\\[^\\]+/i.test(text)) {
    return text.replace(/^[A-Za-z]:\\Users\\[^\\]+/i, 'C:\\Users\\<redacted>')
  }
  return '<redacted-absolute-path>'
}

function sanitizeGatewaySkillsPayload(input: unknown): unknown {
  if (typeof input === 'string') return sanitizePathLike(input)
  if (Array.isArray(input)) return input.map((item) => sanitizeGatewaySkillsPayload(item))
  if (!input || typeof input !== 'object') return input

  const output: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    output[key] = sanitizeGatewaySkillsPayload(value)
  }
  return output
}

function toArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0) : []
}

function humanizeSkillName(name: string): string {
  return name
    .split(/[-_]/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

function resolveGatewaySkillSource(source: string | undefined, bundled: boolean | undefined): SkillSource {
  if (bundled || source?.includes('bundled')) return 'bundled'
  if (source?.includes('workspace')) return 'workspace'
  if (source?.includes('managed')) return 'managed'
  return 'extra'
}

function hasFailedConfigChecks(configChecks: unknown): boolean {
  if (!Array.isArray(configChecks)) return false
  return configChecks.some((item) => item && typeof item === 'object' && 'ok' in item && (item as { ok?: unknown }).ok === false)
}

function hasMissingRequirements(missing: GatewaySkillRow['missing']): boolean {
  if (!missing) return false
  return [
    ...(missing.bins ?? []),
    ...(missing.anyBins ?? []),
    ...(missing.env ?? []),
    ...(missing.config ?? []),
    ...(missing.os ?? []),
  ].length > 0
}

function extractGatewaySkillRows(payload: unknown): GatewaySkillRow[] {
  if (!payload || typeof payload !== 'object') return []
  const root = payload as Record<string, unknown>
  const list = Array.isArray(root.skills)
    ? root.skills
    : Array.isArray(root.items)
      ? root.items
      : []
  return list.filter((item): item is GatewaySkillRow => item != null && typeof item === 'object')
}

function gatewaySkillToCard(row: GatewaySkillRow): Skill {
  const name = (row.skillKey || row.name || 'unknown').trim()
  const source = resolveGatewaySkillSource(row.source, row.bundled)
  const envRequirements = toArray(row.requirements?.env)
  const sensitiveEnv = envRequirements.filter((item) => /key|token|secret/i.test(item))
  const missingEnv = new Set(toArray(row.missing?.env))
  const requiresApiKey = sensitiveEnv.length > 0
  const apiKeyConfigured = !requiresApiKey || sensitiveEnv.every((item) => !missingEnv.has(item))
  const status: SkillStatus =
    row.disabled === true
      ? 'disabled'
      : row.blockedByAllowlist === true || hasMissingRequirements(row.missing) || hasFailedConfigChecks(row.configChecks)
        ? 'error'
        : 'active'

  const baseTags = [
    sourceConfig[source].label,
    ...(row.always ? ['always'] : []),
    ...(row.blockedByAllowlist ? ['allowlist'] : []),
    ...toArray(row.requirements?.bins).slice(0, 2),
    ...sensitiveEnv.slice(0, 2),
  ]

  return {
    id: `gateway-${name}`,
    name,
    displayName: humanizeSkillName(name),
    description: row.description?.trim() || '暂无描述',
    version: row.version?.trim() || '—',
    author: row.author?.trim() || sourceConfig[source].label,
    status,
    source,
    location: sanitizePathLike(row.baseDir || row.filePath || '—'),
    category:
      source === 'bundled'
        ? '内置技能'
        : source === 'managed'
          ? '已安装技能'
          : source === 'workspace'
            ? '工作区技能'
            : '扩展目录技能',
    icon: row.emoji?.trim() || '🧩',
    requiresApiKey,
    apiKeyConfigured,
    apiKeyEnvVar: sensitiveEnv[0],
    enabledAgents: [],
    usageCount24h: 0,
    tags: Array.from(new Set(baseTags.filter(Boolean))),
  }
}

function collectPathEntries(input: unknown, prefix = ''): Array<{ key: string; value: string }> {
  if (!input || typeof input !== 'object') return []
  const entries: Array<{ key: string; value: string }> = []
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    const nextKey = prefix ? `${prefix}.${key}` : key
    if (typeof value === 'string' && isAbsolutePathLike(value)) {
      entries.push({ key: nextKey, value: sanitizePathLike(value) })
      continue
    }
    if (value && typeof value === 'object') {
      entries.push(...collectPathEntries(value, nextKey))
    }
  }
  return entries
}

function SkillCard({ skill, onSelect }: { skill: Skill; onSelect: (s: Skill) => void }) {
  const sc = statusConfig[skill.status]
  const src = sourceConfig[skill.source]

  return (
    <Card
      className={cn(
        'hover:shadow-md transition-all cursor-pointer group',
        skill.status === 'error' && 'border-rose-500/20',
        skill.status === 'disabled' && 'opacity-70',
      )}
      onClick={() => onSelect(skill)}
    >
      <CardContent className="p-4">
        <div className="flex items-start justify-between gap-3 mb-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-muted flex items-center justify-center text-lg">{skill.icon}</div>
            <div className="min-w-0">
              <h3 className="font-semibold text-sm break-all">{skill.displayName}</h3>
              <p className="text-[11px] text-muted-foreground font-mono break-all">{skill.name}</p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity mt-1" />
        </div>

        <p className="text-xs text-muted-foreground mb-3 line-clamp-2">{skill.description}</p>

        <div className="flex items-center gap-2 flex-wrap mb-3">
          <Badge className={cn('text-[10px]', sc.color, skill.status === 'active' ? 'bg-emerald-500/10' : skill.status === 'error' ? 'bg-rose-500/10' : 'bg-muted')}>
            <sc.icon className="w-2.5 h-2.5 mr-1" />
            {sc.label}
          </Badge>
          <Badge className={cn('text-[10px]', src.color)}>{src.label}</Badge>
          <Badge variant="outline" className="text-[10px]">v{skill.version}</Badge>
        </div>

        {skill.requiresApiKey && !skill.apiKeyConfigured && (
          <div className="flex items-center gap-1.5 p-2 rounded bg-rose-500/10 text-rose-600 text-[11px] mb-3">
            <AlertCircle className="w-3 h-3 shrink-0" />
            <span>需要配置 {skill.apiKeyEnvVar}</span>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 flex-wrap text-[11px] text-muted-foreground">
          <span className="break-all">Agent: {skill.enabledAgents.length > 0 ? skill.enabledAgents.slice(0, 2).join('、') : '未绑定'}{skill.enabledAgents.length > 2 ? ` +${skill.enabledAgents.length - 2}` : ''}</span>
          <span>24h: {skill.usageCount24h} 次</span>
        </div>
      </CardContent>
    </Card>
  )
}

function MarketplaceCard({
  skill,
  installing,
  onInstall,
  mutationBlocked,
}: {
  skill: MarketplaceSkill
  installing: boolean
  onInstall: (skill: MarketplaceSkill) => void
  mutationBlocked: boolean
}) {
  return (
    <Card className="hover:shadow-md transition-all">
      <CardContent className="p-4">
        <div className="flex items-start gap-3 mb-3">
          <div className="w-10 h-10 rounded-xl bg-muted flex items-center justify-center text-lg shrink-0">{skill.icon}</div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-semibold text-sm break-all">{skill.displayName}</h3>
              <Badge variant="outline" className="text-[10px] shrink-0">v{skill.version}</Badge>
            </div>
            <p className="text-[11px] text-muted-foreground font-mono break-all">{skill.name}</p>
          </div>
        </div>

        <p className="text-xs text-muted-foreground mb-3 line-clamp-2">{skill.description}</p>

        <div className="flex flex-wrap gap-1 mb-3">
          {skill.tags.map((t) => (
            <Badge key={t} variant="secondary" className="text-[10px] font-normal">{t}</Badge>
          ))}
        </div>

        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3 text-[11px] text-muted-foreground flex-wrap">
            <span className="flex items-center gap-1"><Star className="w-3 h-3 text-amber-500" />{skill.stars}</span>
            <span className="flex items-center gap-1"><Download className="w-3 h-3" />{skill.downloads}</span>
            <span>{skill.author}</span>
          </div>
          <Button
            size="sm"
            className="h-7 text-xs w-full sm:w-auto"
            disabled={skill.installed || installing || mutationBlocked}
            onClick={() => onInstall(skill)}
          >
            <Download className={cn('w-3 h-3 mr-1', installing && 'animate-pulse')} />
            {skill.installed ? '已安装' : installing ? '安装中' : '安装'}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

function SkillDetailPanel({
  skill,
  onClose,
  onToggleEnabled,
  onCheckUpdate,
  onUninstall,
  onSaveKey,
  onSaveAgents,
  mutationBlocked,
  mutationBlockedText,
}: {
  skill: Skill
  onClose: () => void
  onToggleEnabled: (skill: Skill, enabled: boolean) => void
  onCheckUpdate: (skill: Skill) => void
  onUninstall: (skill: Skill) => void
  onSaveKey: (skill: Skill, apiKeyValue: string) => void
  onSaveAgents: (skill: Skill, agents: string[]) => void
  mutationBlocked: boolean
  mutationBlockedText: string
}) {
  const sc = statusConfig[skill.status]
  const src = sourceConfig[skill.source]
  const [enabled, setEnabled] = useState(skill.status === 'active')
  const [apiKeyValue, setApiKeyValue] = useState(skill.apiKeyConfigured ? '••••••••••••••••' : '')
  const [boundAgents, setBoundAgents] = useState<string[]>(skill.enabledAgents)

  useEffect(() => {
    setEnabled(skill.status === 'active')
    setApiKeyValue(skill.apiKeyConfigured ? '••••••••••••••••' : '')
    setBoundAgents(skill.enabledAgents)
  }, [skill])

  return (
    <div className="fixed inset-y-0 right-0 w-full max-w-lg bg-card border-l shadow-xl z-50 flex flex-col">
      <div className="flex items-center justify-between gap-3 p-4 border-b shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-muted flex items-center justify-center text-lg">{skill.icon}</div>
          <div className="min-w-0">
            <h2 className="font-bold truncate">{skill.displayName}</h2>
            <p className="text-xs text-muted-foreground font-mono break-all">{skill.name} v{skill.version}</p>
          </div>
        </div>
        <Button variant="ghost" size="icon" onClick={onClose}><X className="w-4 h-4" /></Button>
      </div>

      <div className="flex-1 overflow-y-auto">
        <Tabs defaultValue="info" className="w-full">
          <TabsList className="w-full justify-start rounded-none border-b bg-transparent px-4 h-auto py-1 flex-wrap">
            {[
              { v: 'info', l: '基本信息' },
              { v: 'config', l: '配置' },
              { v: 'agents', l: '代理绑定' },
              { v: 'usage', l: '使用统计' },
            ].map((t) => (
              <TabsTrigger key={t.v} value={t.v} className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent py-2.5 px-3 text-xs">
                {t.l}
              </TabsTrigger>
            ))}
          </TabsList>

          <TabsContent value="info" className="p-4 space-y-4">
            {mutationBlocked ? (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-[11px] text-amber-700 dark:text-amber-300">
                当前限制：{mutationBlockedText}
              </div>
            ) : null}
            {/* Enable toggle */}
            <div className="flex items-center justify-between gap-3 flex-wrap p-4 rounded-lg border bg-muted/30">
              <div className="min-w-0">
                <p className="text-sm font-semibold">启用 Skill</p>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  {SKILL_MUTATION_SUPPORT.toggleEnabled ? '启用后 Agent 可以调用此 Skill' : '当前版本只展示 Gateway 实时状态，启用/禁用接口尚未接入'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!SKILL_MUTATION_SUPPORT.toggleEnabled) return
                  const next = !enabled
                  setEnabled(next)
                  onToggleEnabled(skill, next)
                }}
                className={cn(
                  'w-12 h-[26px] rounded-full flex items-center transition-colors shrink-0',
                  enabled ? 'bg-emerald-500 justify-end' : 'bg-muted justify-start',
                  !SKILL_MUTATION_SUPPORT.toggleEnabled && 'opacity-60 cursor-not-allowed',
                )}
                disabled={!SKILL_MUTATION_SUPPORT.toggleEnabled}
              >
                <div className="w-[22px] h-[22px] rounded-full bg-white shadow mx-0.5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[
                { l: '状态', v: sc.label },
                { l: '来源', v: src.label },
                { l: '版本', v: formatVersionLabel(skill.version) },
                { l: '作者', v: skill.author },
                { l: '分类', v: skill.category },
                { l: '24h 调用', v: `${skill.usageCount24h} 次` },
                { l: '最近使用', v: skill.lastUsed || '从未' },
                { l: '绑定代理', v: `${skill.enabledAgents.length} 个` },
              ].map((item) => (
                <div key={item.l} className="p-3 rounded-lg bg-muted/50">
                  <p className="text-[11px] text-muted-foreground">{item.l}</p>
                  <p className="text-sm font-medium mt-0.5">{item.v}</p>
                </div>
              ))}
            </div>

            <div className="p-3 rounded-lg bg-muted/50">
              <p className="text-[11px] text-muted-foreground mb-1">描述</p>
              <p className="text-sm">{skill.description}</p>
            </div>

              <div className="p-3 rounded-lg bg-muted/50">
              <p className="text-[11px] text-muted-foreground mb-1">安装位置</p>
              <div className="flex items-center gap-2 flex-wrap">
                <code className="text-xs font-mono bg-background px-2 py-1 rounded flex-1 min-w-0 break-all">{skill.location}</code>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 shrink-0"
                  onClick={() => void copyText(skill.location, '路径已复制')}
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>

            <div>
              <p className="text-[11px] text-muted-foreground mb-1.5">标签</p>
              <div className="flex flex-wrap gap-1">
                {skill.tags.map((t) => (
                  <Badge key={t} variant="secondary" className="text-[10px] font-normal">{t}</Badge>
                ))}
              </div>
            </div>

            <div className="flex gap-2 pt-2 flex-wrap">
              <Button variant="outline" size="sm" className="text-xs" onClick={() => onCheckUpdate(skill)} disabled={mutationBlocked}>
                <RefreshCw className="w-3 h-3 mr-1.5" /> 检查更新
              </Button>
              {skill.source !== 'bundled' && (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-xs text-destructive"
                  onClick={() => onUninstall(skill)}
                  disabled={!SKILL_MUTATION_SUPPORT.uninstall}
                >
                  <Trash2 className="w-3 h-3 mr-1.5" /> 卸载
                </Button>
              )}
            </div>
            {!SKILL_MUTATION_SUPPORT.uninstall && skill.source !== 'bundled' ? (
              <p className="text-[11px] text-muted-foreground">当前 Gateway 未暴露卸载接口，此处仅保留状态展示。</p>
            ) : null}
          </TabsContent>

          <TabsContent value="config" className="p-4 space-y-4">
            <div className="rounded-lg border border-dashed bg-muted/20 px-3 py-2 text-[11px] text-muted-foreground">
              当前页已切换为 Gateway 实时 Skill 列表；API Key、参数配置等写操作仍待后端接口支持，当前不再伪保存。
            </div>
            {skill.requiresApiKey && (
              <div className={cn(
                'p-4 rounded-lg border',
                skill.apiKeyConfigured ? 'bg-emerald-500/5 border-emerald-500/20' : 'bg-rose-500/5 border-rose-500/20',
              )}>
                <div className="flex items-center gap-2 mb-2">
                  {skill.apiKeyConfigured ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-rose-500" />
                  )}
                  <span className="text-sm font-medium">API Key 配置</span>
                </div>
                <div className="space-y-2">
                  <div>
                    <label className="text-xs text-muted-foreground">环境变量名</label>
                    <code className="block text-xs font-mono bg-background px-2 py-1.5 rounded mt-1">{skill.apiKeyEnvVar}</code>
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">API Key</label>
                    <input
                      type="password"
                      value={apiKeyValue}
                      placeholder="输入 API Key"
                      onChange={(e) => setApiKeyValue(e.target.value)}
                      className="w-full h-9 px-3 rounded-md border bg-background text-sm outline-none focus:ring-2 focus:ring-primary/50 mt-1"
                    />
                  </div>
                  <Button size="sm" className="text-xs" onClick={() => onSaveKey(skill, apiKeyValue)} disabled={!SKILL_MUTATION_SUPPORT.apiKey}>
                    <Save className="w-3 h-3 mr-1.5" /> 保存 Key
                  </Button>
                </div>
              </div>
            )}

            <div className="space-y-3">
              <p className="text-sm font-semibold">Skill 参数</p>
              <div className="flex items-center justify-between gap-3 flex-wrap p-3 rounded-lg border">
                <div className="min-w-0">
                  <p className="text-sm font-medium">超时时间（秒）</p>
                  <p className="text-[11px] text-muted-foreground">Skill 执行的最大等待时间</p>
                </div>
                <input type="number" defaultValue="30" className="w-20 h-8 px-2 rounded-md border bg-background text-sm text-center outline-none" />
              </div>
              <div className="flex items-center justify-between gap-3 flex-wrap p-3 rounded-lg border">
                <div className="min-w-0">
                  <p className="text-sm font-medium">重试次数</p>
                  <p className="text-[11px] text-muted-foreground">执行失败时自动重试</p>
                </div>
                <input type="number" defaultValue="2" className="w-20 h-8 px-2 rounded-md border bg-background text-sm text-center outline-none" />
              </div>
              <div className="flex items-center justify-between gap-3 flex-wrap p-3 rounded-lg border">
                <div className="min-w-0">
                  <p className="text-sm font-medium">并发限制</p>
                  <p className="text-[11px] text-muted-foreground">同时运行此 Skill 的最大数量</p>
                </div>
                <input type="number" defaultValue="5" className="w-20 h-8 px-2 rounded-md border bg-background text-sm text-center outline-none" />
              </div>
            </div>
          </TabsContent>

          <TabsContent value="agents" className="p-4 space-y-4">
            <p className="text-sm font-semibold">代理权限</p>
            <p className="text-xs text-muted-foreground">
              {SKILL_MUTATION_SUPPORT.agentBinding ? '控制哪些 Agent 可以使用此 Skill' : '当前 Gateway 未暴露代理绑定接口，此处仅保留展示'}
            </p>

            <div className="space-y-2">
              {['龙虾主管', '代码工程师', '代码审查员', '测试专员', '文档撰写员', '调研分析师', '运维助手'].map((agent) => {
                const bound = boundAgents.includes(agent)
                return (
                  <div key={agent} className="flex items-center justify-between gap-3 flex-wrap p-3 rounded-lg border">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className={cn(
                        'w-7 h-7 rounded-lg flex items-center justify-center text-xs',
                        bound ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground',
                      )}>
                        {agent.slice(0, 1)}
                      </div>
                      <span className="text-sm font-medium break-all">{agent}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setBoundAgents((prev) => (
                        prev.includes(agent) ? prev.filter((item) => item !== agent) : [...prev, agent]
                      ))}
                      className={cn(
                        'w-10 h-[22px] rounded-full flex items-center transition-colors shrink-0',
                        bound ? 'bg-primary justify-end' : 'bg-muted justify-start',
                        !SKILL_MUTATION_SUPPORT.agentBinding && 'opacity-60 cursor-not-allowed',
                      )}
                      disabled={!SKILL_MUTATION_SUPPORT.agentBinding}
                    >
                      <div className="w-[18px] h-[18px] rounded-full bg-white shadow mx-0.5" />
                    </button>
                  </div>
                )
              })}
            </div>
          </TabsContent>

          <TabsContent value="usage" className="p-4 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-3 rounded-lg bg-muted/50 text-center">
                <p className="text-xl font-bold">{skill.usageCount24h}</p>
                <p className="text-[11px] text-muted-foreground">24h 调用</p>
              </div>
              <div className="p-3 rounded-lg bg-muted/50 text-center">
                <p className="text-xl font-bold">{skill.usageCount24h * 7}</p>
                <p className="text-[11px] text-muted-foreground">7 日调用</p>
              </div>
              <div className="p-3 rounded-lg bg-muted/50 text-center">
                <p className="text-xl font-bold">{skill.enabledAgents.length}</p>
                <p className="text-[11px] text-muted-foreground">绑定代理</p>
              </div>
            </div>

            <div>
              <p className="text-sm font-semibold mb-2">最近调用记录</p>
              <div className="space-y-2">
                {skill.usageCount24h > 0 ? [
                  { time: '14:52', agent: skill.enabledAgents[0] || '未知', result: '成功', duration: '1.2s' },
                  { time: '14:38', agent: skill.enabledAgents[0] || '未知', result: '成功', duration: '0.8s' },
                  { time: '14:15', agent: skill.enabledAgents[skill.enabledAgents.length > 1 ? 1 : 0] || '未知', result: '成功', duration: '2.1s' },
                  { time: '13:50', agent: skill.enabledAgents[0] || '未知', result: '成功', duration: '0.5s' },
                  { time: '13:22', agent: skill.enabledAgents[0] || '未知', result: '失败', duration: '30s' },
                ].map((r, i) => (
                  <div key={i} className="flex items-center gap-3 flex-wrap p-2.5 rounded-lg border text-xs">
                    <span className="text-muted-foreground font-mono w-10 shrink-0">{r.time}</span>
                    <Badge variant="secondary" className="text-[10px]">{r.agent}</Badge>
                    <span className={r.result === '成功' ? 'text-emerald-500' : 'text-rose-500'}>{r.result}</span>
                    <span className="text-muted-foreground ml-auto">{r.duration}</span>
                  </div>
                )) : (
                  <div className="text-center text-sm text-muted-foreground py-8">暂无调用记录</div>
                )}
              </div>
            </div>
            <Button size="sm" className="w-full text-xs" onClick={() => onSaveAgents(skill, boundAgents)} disabled={!SKILL_MUTATION_SUPPORT.agentBinding}>
              <Save className="w-3 h-3 mr-1.5" /> 保存代理权限
            </Button>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  )
}

export default function Skills() {
  const readOnly = usePanelPolicyStore((s) => s.readOnly)
  const allowMutations = usePanelPolicyStore((s) => s.allowMutations)
  const [skills, setSkills] = useState<Skill[]>([])
  const [marketplace, setMarketplace] = useState<MarketplaceSkill[]>(mockMarketplace)
  const [selected, setSelected] = useState<Skill | null>(null)
  const [filter, setFilter] = useState<'all' | 'active' | 'disabled' | 'error'>('all')
  const [searchTerm, setSearchTerm] = useState('')
  const [marketSearchTerm, setMarketSearchTerm] = useState('')
  const [tab, setTab] = useState('installed')
  const [gatewaySkills, setGatewaySkills] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [installingSkill, setInstallingSkill] = useState<string | null>(null)
  const [showGatewayDiagnostics, setShowGatewayDiagnostics] = useState(false)
  const mutationsBlocked = readOnly || !allowMutations
  const mutationBlockedText = readOnly ? '当前面板处于只读模式' : '当前已禁用变更操作'

  const applyGatewaySkills = useCallback((payload: unknown) => {
    const nextSkills = extractGatewaySkillRows(payload).map(gatewaySkillToCard)
    setSkills(nextSkills)
    setMarketplace((prev) => prev.map((item) => ({
      ...item,
      installed: nextSkills.some((skill) => skill.name === item.name),
    })))
    setSelected((prev) => {
      if (!prev) return prev
      return nextSkills.find((item) => item.id === prev.id || item.name === prev.name) ?? null
    })
  }, [])

  const loadGatewaySkills = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api.skillsStatus()
      if (res.ok && res.data) {
        setGatewaySkills(res.data)
        applyGatewaySkills(res.data)
      } else {
        setGatewaySkills(null)
        setSkills([])
      }
    } catch {
      setGatewaySkills(null)
      setSkills([])
    } finally {
      setLoading(false)
    }
  }, [applyGatewaySkills])

  useEffect(() => {
    void loadGatewaySkills()
  }, [loadGatewaySkills])

  const updateSkill = (skillId: string, updater: (skill: Skill) => Skill) => {
    setSkills((prev) => prev.map((item) => (item.id === skillId ? updater(item) : item)))
    setSelected((prev) => (prev && prev.id === skillId ? updater(prev) : prev))
  }

  const filtered = skills.filter((s) => {
    if (filter !== 'all' && s.status !== filter) return false
    if (searchTerm && !s.displayName.toLowerCase().includes(searchTerm.toLowerCase()) && !s.name.toLowerCase().includes(searchTerm.toLowerCase())) return false
    return true
  })

  const filteredMarketplace = marketplace.filter((s) => {
    if (!marketSearchTerm) return true
    const q = marketSearchTerm.toLowerCase()
    return (
      s.displayName.toLowerCase().includes(q) ||
      s.name.toLowerCase().includes(q) ||
      s.description.toLowerCase().includes(q)
    )
  })

  const categories = [...new Set(skills.map((s) => s.category))]
  const sanitizedGatewaySkills = gatewaySkills != null ? sanitizeGatewaySkillsPayload(gatewaySkills) : null
  const gatewayPathEntries = collectPathEntries(gatewaySkills).slice(0, 8)
  const gatewaySkillSummary = gatewaySkills && typeof gatewaySkills === 'object'
    ? {
        topLevelKeys: Object.keys(gatewaySkills as Record<string, unknown>).length,
        skillsCount: Array.isArray((gatewaySkills as Record<string, unknown>).skills)
          ? ((gatewaySkills as Record<string, unknown>).skills as unknown[]).length
          : Array.isArray((gatewaySkills as Record<string, unknown>).items)
            ? ((gatewaySkills as Record<string, unknown>).items as unknown[]).length
            : 0,
        pathCount: gatewayPathEntries.length,
      }
    : null

  const handleInstallSkill = async (skill: MarketplaceSkill) => {
    if (mutationsBlocked) {
      toast(mutationBlockedText, 'error')
      return
    }
    setInstallingSkill(skill.name)
    try {
      const res = await api.skillsInstall({ name: skill.name })
      if ((res as { ok?: boolean; error?: string }).ok === false) {
        throw new Error((res as { error?: string }).error || '安装失败')
      }
      await loadGatewaySkills()
      toast(`已安装 ${skill.displayName}`, 'success')
      setTab('installed')
    } catch (e) {
      toast(e instanceof Error ? e.message : '安装失败', 'error')
    } finally {
      setInstallingSkill(null)
    }
  }

  const handleToggleEnabled = (skill: Skill, enabled: boolean) => {
    toast(
      `当前 Gateway 未暴露 ${enabled ? '启用' : '禁用'} Skill 的写接口，暂只展示实时状态`,
      'info',
    )
  }

  const handleCheckUpdate = async (skill: Skill) => {
    if (mutationsBlocked) {
      toast(mutationBlockedText, 'error')
      return
    }
    const previousStatus = skill.status
    updateSkill(skill.id, (current) => ({ ...current, status: 'updating' }))
    try {
      const res = await api.skillsUpdate({ name: skill.name })
      if ((res as { ok?: boolean; error?: string }).ok === false) {
        throw new Error((res as { error?: string }).error || '更新失败')
      }
      updateSkill(skill.id, (current) => ({
        ...current,
        status: previousStatus === 'disabled' ? 'disabled' : 'active',
      }))
      await loadGatewaySkills()
      toast(`${skill.displayName} 已检查更新`, 'success')
    } catch (e) {
      updateSkill(skill.id, (current) => ({ ...current, status: 'error' }))
      toast(e instanceof Error ? e.message : '更新失败', 'error')
    }
  }

  const handleUninstall = (skill: Skill) => {
    toast(`当前 Gateway 未暴露卸载 ${skill.displayName} 的接口`, 'info')
  }

  const handleSaveKey = (skill: Skill, apiKeyValue: string) => {
    if (!apiKeyValue.trim()) {
      toast('请输入有效的 Key', 'error')
      return
    }
    toast(`当前 Gateway 未暴露 ${skill.displayName} 的 API Key 写接口`, 'info')
  }

  const handleSaveAgents = (skill: Skill, agents: string[]) => {
    if (agents.length === 0) {
      toast('当前仅支持展示真实状态，代理绑定接口尚未接入', 'info')
      return
    }
    toast(`当前 Gateway 未暴露 ${skill.displayName} 的代理绑定写接口`, 'info')
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold">Skills 管理</h1>
          <p className="text-sm text-muted-foreground mt-1">管理、配置和安装 OpenClaw Skills 扩展能力</p>
          {mutationsBlocked ? (
            <p className="text-sm text-muted-foreground mt-1">当前限制：{mutationBlockedText}</p>
          ) : null}
        </div>
        <div className="flex gap-2 flex-wrap w-full sm:w-auto">
          <Button variant="outline" size="sm" className="w-full sm:w-auto" onClick={() => void copyText('~/.openclaw/skills', 'Skills 目录路径已复制')}>
            <FolderOpen className="w-4 h-4 mr-2" /> 打开 Skills 目录
          </Button>
          <Button size="sm" className="w-full sm:w-auto" onClick={() => {
            setTab('marketplace')
            toast('已切换到 Skill 市场', 'info')
          }}>
            <Plus className="w-4 h-4 mr-2" /> 安装 Skill
          </Button>
        </div>
      </div>

      <PanelAuditStrip
        scope="skills"
        label="安装 / 更新 Skill 时由后端推送的审计摘要；关闭后仍可在协作页事件流中查看后续推送。"
      />

      {/* Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center">
              <Puzzle className="w-5 h-5 text-primary" />
            </div>
            <div>
              <p className="text-2xl font-bold">{skills.length}</p>
              <p className="text-xs text-muted-foreground">已安装</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-emerald-500/10 flex items-center justify-center">
              <CheckCircle2 className="w-5 h-5 text-emerald-500" />
            </div>
            <div>
              <p className="text-2xl font-bold">{skills.filter((s) => s.status === 'active').length}</p>
              <p className="text-xs text-muted-foreground">运行中</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-rose-500/10 flex items-center justify-center">
              <AlertCircle className="w-5 h-5 text-rose-500" />
            </div>
            <div>
              <p className="text-2xl font-bold">{skills.filter((s) => s.status === 'error').length}</p>
              <p className="text-xs text-muted-foreground">异常</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-violet-500/10 flex items-center justify-center">
              <Zap className="w-5 h-5 text-violet-500" />
            </div>
            <div>
              <p className="text-2xl font-bold">{skills.reduce((s, sk) => s + sk.usageCount24h, 0)}</p>
              <p className="text-xs text-muted-foreground">24h 总调用</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {loading && !gatewaySkills && (
        <Card>
          <CardContent className="p-4 text-sm text-muted-foreground">正在从 Gateway 同步 Skills 状态…</CardContent>
        </Card>
      )}
      {gatewaySkills != null && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Gateway Skills 状态</CardTitle>
            <CardDescription>默认展示摘要与脱敏诊断信息；仅在需要排障时再展开完整诊断 JSON</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-lg border bg-muted/30 p-4">
                <p className="text-xs text-muted-foreground">顶层字段</p>
                <p className="text-2xl font-bold mt-1">{gatewaySkillSummary?.topLevelKeys ?? 0}</p>
              </div>
              <div className="rounded-lg border bg-muted/30 p-4">
                <p className="text-xs text-muted-foreground">识别到的 Skill 条目</p>
                <p className="text-2xl font-bold mt-1">{gatewaySkillSummary?.skillsCount ?? 0}</p>
              </div>
              <div className="rounded-lg border bg-muted/30 p-4">
                <p className="text-xs text-muted-foreground">已脱敏路径字段</p>
                <p className="text-2xl font-bold mt-1">{gatewaySkillSummary?.pathCount ?? 0}</p>
              </div>
            </div>

            {gatewayPathEntries.length > 0 ? (
              <div className="rounded-lg border border-dashed bg-muted/20 p-3 space-y-2">
                <div className="flex items-center gap-2">
                  <Shield className="w-4 h-4 text-amber-500" />
                  <p className="text-sm font-medium">路径信息已做脱敏展示</p>
                </div>
                <div className="space-y-2">
                  {gatewayPathEntries.map((entry) => (
                    <div key={entry.key} className="rounded-md border bg-background/70 px-3 py-2">
                      <p className="text-[11px] text-muted-foreground font-mono">{entry.key}</p>
                      <p className="text-xs font-mono break-all mt-1">{entry.value}</p>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-dashed bg-muted/20 p-3 text-sm text-muted-foreground">
                当前诊断数据中未检测到需要脱敏的宿主机绝对路径。
              </div>
            )}

            <div className="flex gap-2 flex-wrap">
              <Button
                variant="outline"
                size="sm"
                type="button"
                onClick={() => setShowGatewayDiagnostics((prev) => !prev)}
              >
                <Eye className="w-4 h-4 mr-2" />
                {showGatewayDiagnostics ? '收起诊断 JSON' : '展开诊断 JSON'}
              </Button>
              <Button
                variant="outline"
                size="sm"
                type="button"
                onClick={() => void copyText(JSON.stringify(sanitizedGatewaySkills, null, 2), '已复制脱敏后的诊断 JSON')}
              >
                <Code2 className="w-4 h-4 mr-2" />
                复制脱敏 JSON
              </Button>
            </div>

            {showGatewayDiagnostics ? (
              <pre className="text-xs font-mono bg-muted/50 rounded-md p-3 overflow-auto max-h-80 border">
                {JSON.stringify(sanitizedGatewaySkills, null, 2)}
              </pre>
            ) : null}
          </CardContent>
        </Card>
      )}

      <PageStateBanner
        title="Skills 页状态"
        badges={[
          { label: '已安装列表远端真实', tone: 'runtime' },
          { label: '市场列表前端演示', tone: 'mixed' },
          { label: '部分写接口待后端支持', tone: 'readonly' },
        ]}
        description={
          <>
            已安装 Skill 列表当前优先展示 Gateway `skills.status` 的真实结果。
            启用/禁用、卸载、API Key 保存、代理绑定等写操作仍待后端接口支持，当前已改为明确说明，不再伪造本地成功态。
          </>
        }
        currentLimit={mutationsBlocked ? mutationBlockedText : null}
      />

      <Tabs value={tab} onValueChange={setTab} className="space-y-4">
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="installed">已安装 ({skills.length})</TabsTrigger>
          <TabsTrigger value="marketplace">Skill 市场</TabsTrigger>
        </TabsList>

        <TabsContent value="installed" className="space-y-4">
          {/* Filters */}
          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex items-center gap-2 flex-1 max-w-sm bg-card border rounded-md px-3 py-1.5">
              <Search className="w-4 h-4 text-muted-foreground" />
              <input
                type="text"
                placeholder="搜索 Skill 名称…"
                className="flex-1 bg-transparent text-sm outline-none"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
            {(['all', 'active', 'disabled', 'error'] as const).map((s) => (
              <Button
                key={s}
                variant={filter === s ? 'default' : 'outline'}
                size="sm"
                onClick={() => setFilter(s)}
              >
                {s === 'all' ? '全部' : statusConfig[s].label}
                <span className="ml-1.5 text-xs opacity-70">
                  {s === 'all' ? skills.length : skills.filter((sk) => sk.status === s).length}
                </span>
              </Button>
            ))}
          </div>

          {/* Grouped by category */}
          {categories.map((cat) => {
            const catSkills = filtered.filter((s) => s.category === cat)
            if (catSkills.length === 0) return null
            return (
              <div key={cat}>
                <h3 className="text-sm font-semibold text-muted-foreground mb-3 flex items-center gap-2">
                  <Tag className="w-3.5 h-3.5" />
                  {cat}
                  <Badge variant="secondary" className="text-[10px]">{catSkills.length}</Badge>
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {catSkills.map((s) => (
                    <SkillCard key={s.id} skill={s} onSelect={setSelected} />
                  ))}
                </div>
              </div>
            )
          })}

          {filtered.length === 0 && (
            <div className="flex flex-col items-center justify-center h-40 text-sm text-muted-foreground gap-2">
              <Puzzle className="w-8 h-8" />
              <span>没有匹配的 Skill</span>
            </div>
          )}
        </TabsContent>

        <TabsContent value="marketplace" className="space-y-4">
          <div className="flex items-center gap-2 max-w-sm bg-card border rounded-md px-3 py-1.5">
            <Search className="w-4 h-4 text-muted-foreground" />
            <input
              type="text"
              placeholder="搜索 Skill 市场…"
              className="flex-1 bg-transparent text-sm outline-none"
              value={marketSearchTerm}
              onChange={(e) => setMarketSearchTerm(e.target.value)}
            />
          </div>

          <div className="p-4 rounded-lg border bg-primary/5">
            <div className="flex items-center gap-2 mb-1">
              <PackagePlus className="w-4 h-4 text-primary" />
              <span className="text-sm font-semibold">Skill 市场</span>
            </div>
            <p className="text-xs text-muted-foreground">浏览和安装社区提供的 Skills，扩展 AI 代理的能力边界</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filteredMarketplace.map((s) => (
              <MarketplaceCard
                key={s.id}
                skill={s}
                installing={installingSkill === s.name}
                onInstall={handleInstallSkill}
                mutationBlocked={mutationsBlocked}
              />
            ))}
          </div>
          {filteredMarketplace.length === 0 && (
            <div className="flex flex-col items-center justify-center h-40 text-sm text-muted-foreground gap-2">
              <PackagePlus className="w-8 h-8" />
              <span>没有匹配的市场 Skill</span>
            </div>
          )}
        </TabsContent>
      </Tabs>

      {/* Detail panel */}
      {selected && (
        <>
          <div className="fixed inset-0 bg-black/30 z-40" onClick={() => setSelected(null)} />
          <SkillDetailPanel
            skill={selected}
            onClose={() => setSelected(null)}
            onToggleEnabled={handleToggleEnabled}
            onCheckUpdate={handleCheckUpdate}
            onUninstall={handleUninstall}
            onSaveKey={handleSaveKey}
            onSaveAgents={handleSaveAgents}
            mutationBlocked={mutationsBlocked}
            mutationBlockedText={mutationBlockedText}
          />
        </>
      )}
    </div>
  )
}
