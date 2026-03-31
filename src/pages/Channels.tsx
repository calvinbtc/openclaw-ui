import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Radio, Plus, Settings2, Power, PowerOff, Trash2, TestTube2, RefreshCw,
  CheckCircle2, XCircle, AlertCircle, ChevronRight, X, Eye, EyeOff,
  Save, QrCode, Globe, Bot, MessageSquare, Users, Hash, Link2,
  ExternalLink, Copy, ToggleLeft, ToggleRight, Pencil, Download, Upload, RotateCcw, CloudUpload,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { PanelAuditStrip } from '@/components/PanelAuditStrip'
import { HighRiskActionButton } from '@/components/HighRiskActionButton'
import { DraftWorkspaceBanner } from '@/components/DraftWorkspaceBanner'
import { SaveCheckPanel } from '@/components/SaveCheckPanel'
import { SaveStateNotice } from '@/components/SaveStateNotice'
import {
  cloneChannel,
  createCustomChannel,
  deriveChannelStatusFromGatewayRaw,
  inspectChannelDraft,
  mergeGatewayAndMockChannels,
  type ChannelConfig,
  type ChannelStatus,
  type ConfigField,
} from '@/lib/channels-config'
import { configPayloadToMergeRoot, stringifyConfigRoot } from '@/lib/config-merge-root'
import { mergeChannelsIntoConfigRoot, validateChannelsForGatewayPush } from '@/lib/channels-merge'
import { cn } from '@/lib/utils'
import { useGatewayStore } from '@/stores/gateway'
import { usePanelPolicyStore } from '@/stores/panel-policy'
import { api } from '@/lib/api'
import { exportDraftWithFeedback, importDraftWithFeedback, resetDraftWithFeedback } from '@/lib/draft-workspace'
import { toast } from '@/lib/toast'
import { downloadDraftBackup } from '@/lib/local-draft'
import { useLocalDraftPersistence } from '@/hooks/useLocalDraftPersistence'

const statusConfig: Record<ChannelStatus, { label: string; color: string; icon: React.ElementType }> = {
  connected: { label: '已连接', color: 'text-emerald-500', icon: CheckCircle2 },
  disconnected: { label: '未连接', color: 'text-gray-400', icon: XCircle },
  error: { label: '异常', color: 'text-rose-500', icon: AlertCircle },
  pending: { label: '连接中', color: 'text-amber-500', icon: RefreshCw },
}
const CHANNELS_DRAFT_KEY = 'openclaw-ui-channels-draft'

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
  const isTemplate = channel.template === true

  return (
    <Card className={cn(
      'hover:shadow-md transition-all cursor-pointer group',
      channel.enabled && channel.status === 'connected' && 'border-emerald-500/20',
      !channel.enabled && !isTemplate && 'opacity-70',
      isTemplate && 'border-dashed',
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
                {isTemplate ? (
                  <Badge variant="secondary" className="text-[10px]">接入模板</Badge>
                ) : channel.enabled ? (
                  <Badge variant="success" className="text-[10px]">已启用</Badge>
                ) : (
                  <Badge variant="secondary" className="text-[10px]">未启用</Badge>
                )}
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                {isTemplate ? `${channel.description}（当前为模板，尚未发现真实接入）` : channel.description}
              </p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity mt-1" />
        </div>

        {!isTemplate && channel.enabled && (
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

        {isTemplate ? (
          <div className="mt-2 p-2.5 rounded-lg border border-dashed text-center text-xs text-muted-foreground">
            点击按此模板创建本地草稿配置
          </div>
        ) : !channel.enabled ? (
          <div className="mt-2 p-2.5 rounded-lg border border-dashed text-center text-xs text-muted-foreground">
            点击配置并启用此频道
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}

function ChannelEditPanel({
  channel,
  onClose,
  onSave,
  onDelete,
  mutationBlocked,
  mutationBlockedText,
}: {
  channel: ChannelConfig
  onClose: () => void
  onSave: (channel: ChannelConfig, summary: string) => void
  onDelete: (channel: ChannelConfig) => void
  mutationBlocked: boolean
  mutationBlockedText: string
}) {
  const [draft, setDraft] = useState<ChannelConfig>(() => cloneChannel(channel))
  const [testing, setTesting] = useState(false)
  const [reconnecting, setReconnecting] = useState(false)
  const [lastSavedSummary, setLastSavedSummary] = useState<string | null>(null)
  const refreshGateway = useGatewayStore((s) => s.refresh)
  const availableAgents = ['龙虾主管', '代码工程师', '文档撰写员', '测试专员']

  useEffect(() => {
    setDraft(cloneChannel(channel))
    setLastSavedSummary(null)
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
  const persistedDraft = useMemo(
    () => ({ ...draft, template: channel.template ? false : draft.template }),
    [channel.template, draft],
  )
  const draftCheck = useMemo(
    () => inspectChannelDraft(channel.custom ? null : channel, persistedDraft),
    [channel, persistedDraft],
  )
  const isDirty = useMemo(
    () => JSON.stringify(persistedDraft) !== JSON.stringify(channel),
    [channel, persistedDraft],
  )

  useEffect(() => {
    if (isDirty && lastSavedSummary) setLastSavedSummary(null)
  }, [isDirty, lastSavedSummary])

  const handleTest = async () => {
    if (mutationBlocked) {
      toast(mutationBlockedText, 'error')
      return
    }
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
      const t0 = performance.now()
      const res = (await api.channelsStatus()) as {
        ok?: boolean
        data?: { channels?: Record<string, unknown> }
        error?: string
        source?: string
      }
      const rtt = Math.round(performance.now() - t0)
      if (res.ok === false) throw new Error(res.error || 'channels.status 失败')

      const raw = res.data?.channels?.[draft.type] as Record<string, unknown> | undefined
      const nextStatus = deriveChannelStatusFromGatewayRaw(raw)
      setDraft((prev) => ({ ...prev, status: nextStatus }))
      void refreshGateway()

      const snapNote = res.source === 'snapshot' ? '（快照数据，本次可能未带 probe）' : ''
      const statusLabel = statusConfig[nextStatus].label

      if (draft.custom || /^custom-\d+$/i.test(draft.type)) {
        toast(`自定义频道：网关未返回类型「${draft.type}」的状态块；${rtt}ms${snapNote}`, 'info')
        return
      }
      if (!raw) {
        toast(`网关尚无「${draft.type}」状态；请先「提交到 Gateway」写入配置。${rtt}ms${snapNote}`, 'info')
        return
      }
      toast(`${draft.name}：远端状态「${statusLabel}」· ${rtt}ms${snapNote}`, nextStatus === 'error' ? 'error' : 'success')
    } catch (e) {
      setDraft((prev) => ({ ...prev, status: 'error' }))
      toast(e instanceof Error ? e.message : 'channels.status 调用失败', 'error')
    } finally {
      setTesting(false)
    }
  }

  const handleReconnect = async () => {
    if (mutationBlocked) {
      toast(mutationBlockedText, 'error')
      return
    }
    setReconnecting(true)
    setDraft((prev) => ({ ...prev, status: 'pending' }))
    try {
      const t0 = performance.now()
      const res = (await api.channelsStatus()) as {
        ok?: boolean
        data?: { channels?: Record<string, unknown> }
        error?: string
        source?: string
      }
      const rtt = Math.round(performance.now() - t0)
      if (res.ok === false) throw new Error(res.error || 'channels.status 失败')

      const raw = res.data?.channels?.[draft.type] as Record<string, unknown> | undefined
      const nextStatus = deriveChannelStatusFromGatewayRaw(raw)
      setDraft((prev) => ({
        ...prev,
        status: prev.enabled ? nextStatus : 'disconnected',
      }))
      void refreshGateway()

      const snapNote = res.source === 'snapshot' ? '（快照）' : ''
      const label = draft.enabled ? statusConfig[nextStatus].label : statusConfig.disconnected.label
      toast(`${draft.name}：已拉取远端状态「${label}」· ${rtt}ms${snapNote}`, draft.enabled && nextStatus === 'error' ? 'error' : 'success')
    } catch (e) {
      setDraft((prev) => ({
        ...prev,
        status: prev.enabled ? 'error' : 'disconnected',
      }))
      toast(e instanceof Error ? e.message : '重连检测失败', 'error')
    } finally {
      setReconnecting(false)
    }
  }

  const handleAddAccount = () => {
    if (mutationBlocked) {
      toast(mutationBlockedText, 'error')
      return
    }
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
    if (mutationBlocked) {
      toast(mutationBlockedText, 'error')
      return
    }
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
    if (mutationBlocked) {
      toast(mutationBlockedText, 'error')
      return
    }
    const target = draft.accounts.find((acc) => acc.id === id)
    if (!target) return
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
      <div className="flex items-center justify-between gap-3 p-4 border-b shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className={cn('w-10 h-10 rounded-xl flex items-center justify-center text-lg border', draft.color)}>
            {draft.icon}
          </div>
          <div className="min-w-0">
            <h2 className="font-bold truncate">{draft.name} 频道配置</h2>
            <p className="text-xs text-muted-foreground truncate">{draft.description}</p>
          </div>
        </div>
        <Button variant="ghost" size="icon" onClick={onClose}>
          <X className="w-4 h-4" />
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto">
        <Tabs defaultValue="config" className="w-full">
          <TabsList className="w-full justify-start rounded-none border-b bg-transparent px-4 h-auto py-1 flex-wrap">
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

            <div className="flex items-center justify-between gap-3 flex-wrap p-4 rounded-lg border bg-muted/30">
              <div className="min-w-0">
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
              <div className="flex items-center gap-3 p-3 rounded-lg border flex-wrap">
                <sc.icon className={cn('w-5 h-5', sc.color)} />
                <div className="min-w-0">
                  <p className="text-sm font-medium">当前状态：{sc.label}</p>
                  {draft.botName && <p className="text-xs text-muted-foreground">Bot: {draft.botName}</p>}
                </div>
                <div className="ml-auto flex gap-1.5 flex-wrap w-full sm:w-auto">
                  <Button variant="outline" size="sm" className="text-xs h-7" disabled={testing || mutationBlocked} onClick={() => void handleTest()}>
                    <TestTube2 className="w-3 h-3 mr-1" /> {testing ? '测试中' : '测试'}
                  </Button>
                  <Button variant="outline" size="sm" className="text-xs h-7" disabled={reconnecting || mutationBlocked} onClick={() => void handleReconnect()}>
                    <RefreshCw className={cn('w-3 h-3 mr-1', reconnecting && 'animate-spin')} /> 重连
                  </Button>
                </div>
              </div>
            )}

            {draft.type === 'wechat' && draft.enabled && (
              <div className="p-4 rounded-lg border border-dashed border-amber-500/25 bg-amber-500/5 text-left space-y-2">
                <div className="flex items-start gap-2">
                  <QrCode className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-medium text-amber-950 dark:text-amber-100">微信扫码登录（面板未实现）</p>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      当前 OpenClaw UI 不提供二维码生成或登录会话管理。请使用 Gateway 配套流程或命令行完成登录；此处仅保留频道参数编辑与配置提交。
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="text-xs w-full sm:w-auto opacity-60"
                  disabled
                  title="尚未接入：需 Gateway 侧微信登录 API 后再开放"
                >
                  <QrCode className="w-3.5 h-3.5 mr-1.5" /> 生成登录二维码（未接入）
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

            <SaveCheckPanel
              successText="基础字段校验通过"
              errors={draftCheck.errors}
              warnings={draftCheck.warnings}
              currentLimit={mutationBlocked ? mutationBlockedText : null}
              summary={draftCheck.summary}
            />
            <SaveStateNotice
              dirty={isDirty}
              savedText={lastSavedSummary ? `本地草稿已更新：${lastSavedSummary}` : null}
              dirtyText="当前频道存在未保存更改，确认保存后写入面板本地草稿；写入 OpenClaw 请在列表页使用「提交到 Gateway」。"
            />

            <HighRiskActionButton
              className="w-full"
              size="sm"
              idleLabel="保存配置"
              confirmLabel="确认保存"
              busyLabel="保存中…"
              riskText={[
                channel.custom ? '将新增一份新的频道本地草稿。' : `将覆盖频道「${channel.name}」的当前本地草稿。`,
                `变更摘要：${draftCheck.summary}`,
                ...(draftCheck.warnings.length > 0 ? [`注意事项：${draftCheck.warnings.join('；')}`] : []),
              ].join('\n')}
              icon={<Save className="w-3.5 h-3.5" />}
              disabled={mutationBlocked}
              onConfirm={() => {
                if (mutationBlocked) {
                  toast(mutationBlockedText, 'error')
                  return
                }
                if (missingRequired.length > 0) {
                  toast(`请填写：${missingRequired.map((item) => item.label).join('、')}`, 'error')
                  return
                }
                if (draftCheck.errors.length > 0) {
                  toast(draftCheck.errors.join('；'), 'error')
                  return
                }
                const finalizedDraft: ChannelConfig = {
                  ...persistedDraft,
                  template: persistedDraft.template ?? false,
                  status: persistedDraft.enabled
                    ? (persistedDraft.status === 'error' ? 'error' : 'connected')
                    : 'disconnected',
                }
                onSave(finalizedDraft, draftCheck.summary)
                setLastSavedSummary(draftCheck.summary)
                onClose()
              }}
            />
          </TabsContent>

          <TabsContent value="accounts" className="p-4 space-y-4">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <p className="text-sm font-semibold">频道账户</p>
              <Button size="sm" variant="outline" className="text-xs h-7" disabled={mutationBlocked} onClick={handleAddAccount}>
                <Plus className="w-3 h-3 mr-1" /> 添加账户
              </Button>
            </div>

            {draft.accounts.length > 0 ? (
              <div className="space-y-2">
                {draft.accounts.map((acc) => {
                  const accStatus = statusConfig[acc.status]
                  return (
                    <div key={acc.id} className="flex items-center justify-between gap-3 flex-wrap p-3 rounded-lg border">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={cn(
                          'w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold',
                          acc.status === 'connected' ? 'bg-emerald-500/10 text-emerald-600' : 'bg-muted text-muted-foreground',
                        )}>
                          {acc.name.slice(0, 1)}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-medium break-all">{acc.name}</span>
                            {acc.isDefault && <Badge variant="outline" className="text-[9px] px-1 py-0">默认</Badge>}
                          </div>
                          <div className="flex items-center gap-2 text-[11px] text-muted-foreground flex-wrap">
                            <accStatus.icon className={cn('w-3 h-3', accStatus.color)} />
                            <span>{accStatus.label}</span>
                            {acc.lastActive && <span>· 活跃于 {acc.lastActive}</span>}
                          </div>
                        </div>
                      </div>
                      <div className="flex gap-1 shrink-0">
                        <Button variant="ghost" size="icon" className="h-7 w-7" disabled={mutationBlocked} onClick={() => handleEditAccount(acc.id)}>
                          <Pencil className="w-3 h-3" />
                        </Button>
                        <HighRiskActionButton
                          variant="ghost"
                          size="sm"
                          className="h-7 text-destructive text-[11px] px-2"
                          idleLabel="删除"
                          confirmLabel="确认删除"
                          busyLabel="删除中…"
                          riskLabel="账户删除"
                          riskText={`再次点击将删除账户「${acc.name}」。`}
                          tone="danger"
                          icon={<Trash2 className="w-3 h-3" />}
                          disabled={mutationBlocked}
                          onConfirm={() => handleDeleteAccount(acc.id)}
                        />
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
                  <div key={agent} className="flex items-center justify-between gap-3 flex-wrap p-3 rounded-lg border">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={cn(
                        'w-8 h-8 rounded-lg flex items-center justify-center',
                        bound ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground',
                      )}>
                        <Bot className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium break-all">{agent}</p>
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

            <Button
              size="sm"
              className="w-full"
              disabled={mutationBlocked}
              onClick={() => {
                if (mutationBlocked) {
                  toast(mutationBlockedText, 'error')
                  return
                }
                toast('代理绑定草稿已更新，点击“保存配置”即可生效', 'success')
              }}
            >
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
                <div key={item.label} className="flex items-center justify-between gap-3 flex-wrap p-3 rounded-lg border">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{item.label}</p>
                    <p className="text-[11px] text-muted-foreground">{item.desc}</p>
                  </div>
                  <input type="number" defaultValue={item.defaultValue} className="w-20 h-8 px-2 rounded-md border bg-background text-sm text-center outline-none" />
                </div>
              ))}
            </div>

            <div className="pt-2 border-t">
              <p className="text-sm font-semibold text-destructive mb-3">危险操作</p>
              <div className="flex gap-2 flex-col sm:flex-row">
                <Button
                  variant="outline"
                  size="sm"
                  className="text-destructive text-xs"
                  disabled={mutationBlocked}
                  onClick={() => {
                    if (mutationBlocked) {
                      toast(mutationBlockedText, 'error')
                      return
                    }
                    setDraft((prev) => ({ ...prev, enabled: false, status: 'disconnected' }))
                    toast('频道已断开', 'success')
                  }}
                >
                  <PowerOff className="w-3 h-3 mr-1.5" /> 断开连接
                </Button>
                <HighRiskActionButton
                  variant="outline"
                  size="sm"
                  className="text-destructive text-xs"
                  idleLabel="删除频道"
                  confirmLabel="确认删除"
                  busyLabel="删除中…"
                  riskLabel="草稿删除"
                  riskMeta="会从当前面板配置中移除"
                  riskText={`再次点击将删除频道草稿「${draft.name}」，模板频道也会从当前面板草稿中移除。`}
                  tone="danger"
                  icon={<Trash2 className="w-3 h-3" />}
                  disabled={mutationBlocked}
                  onConfirm={() => {
                    if (mutationBlocked) {
                      toast(mutationBlockedText, 'error')
                      return
                    }
                    onDelete(draft)
                    onClose()
                  }}
                />
              </div>
            </div>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  )
}

export default function Channels() {
  const readOnly = usePanelPolicyStore((s) => s.readOnly)
  const allowMutations = usePanelPolicyStore((s) => s.allowMutations)
  const [editing, setEditing] = useState<ChannelConfig | null>(null)
  const [customChannels, setCustomChannels] = useState<ChannelConfig[]>([])
  const [channelOverrides, setChannelOverrides] = useState<Record<string, ChannelConfig>>({})
  const [hiddenTypes, setHiddenTypes] = useState<string[]>([])
  const [lastDraftChangeSummary, setLastDraftChangeSummary] = useState<string | null>(null)
  const [pushLoading, setPushLoading] = useState(false)
  const { channels: gatewayChannels, channelOrder, channelLabels, refresh } = useGatewayStore()
  const mutationsBlocked = readOnly || !allowMutations
  const mutationBlockedText = readOnly ? '当前面板处于只读模式' : '当前已禁用变更操作'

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

  const actualChannels = useMemo(
    () => channelsList.filter((channel) => channel.template !== true),
    [channelsList],
  )
  const templateChannels = useMemo(
    () => channelsList.filter((channel) => channel.template === true),
    [channelsList],
  )

  const draftPayload = useMemo(() => ({
    customChannels,
    channelOverrides,
    hiddenTypes,
  }), [channelOverrides, customChannels, hiddenTypes])
  const hasLocalDraft = customChannels.length > 0 || Object.keys(channelOverrides).length > 0 || hiddenTypes.length > 0

  const handleHydrateDraft = useCallback((stored: {
    customChannels?: ChannelConfig[]
    channelOverrides?: Record<string, ChannelConfig>
    hiddenTypes?: string[]
  }) => {
    setCustomChannels(stored.customChannels ?? [])
    setChannelOverrides(stored.channelOverrides ?? {})
    setHiddenTypes(stored.hiddenTypes ?? [])
  }, [])

  const { draftHydrated } = useLocalDraftPersistence({
    storageKey: CHANNELS_DRAFT_KEY,
    value: draftPayload,
    hasDraft: hasLocalDraft,
    onHydrate: handleHydrateDraft,
  })

  const saveChannel = (channel: ChannelConfig, summary: string) => {
    if (mutationsBlocked) {
      toast(mutationBlockedText, 'error')
      return
    }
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
    setLastDraftChangeSummary(summary)
    toast(`已保存 ${channel.name} 草稿：${summary}`, 'success')
  }

  const deleteChannel = (channel: ChannelConfig) => {
    if (mutationsBlocked) {
      toast(mutationBlockedText, 'error')
      return
    }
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
    setLastDraftChangeSummary(`删除频道草稿：${channel.name}`)
    toast(`已删除 ${channel.name}`, 'success')
  }

  const enabledCount = actualChannels.filter((c) => c.enabled).length
  const connectedCount = actualChannels.filter((c) => c.status === 'connected').length
  const templateCount = templateChannels.length

  const handleExportDraft = () => {
    exportDraftWithFeedback('openclaw-channels-draft', {
      exportedAt: new Date().toISOString(),
      customChannels,
      channelOverrides,
      hiddenTypes,
    }, '频道草稿已导出')
  }

  const handleImportDraft = async () => {
    await importDraftWithFeedback<{
      customChannels?: ChannelConfig[]
      channelOverrides?: Record<string, ChannelConfig>
      hiddenTypes?: string[]
    }>({
      blocked: mutationsBlocked,
      blockedMessage: mutationBlockedText,
      apply: (payload) => {
        setCustomChannels(payload.customChannels ?? [])
        setChannelOverrides(payload.channelOverrides ?? {})
        setHiddenTypes(payload.hiddenTypes ?? [])
      },
      onImported: () => {
        setLastDraftChangeSummary('已导入频道草稿文件')
      },
      successMessage: '频道草稿已导入',
    })
  }

  const handleResetDraft = () => {
    resetDraftWithFeedback({
      blocked: mutationsBlocked,
      blockedMessage: mutationBlockedText,
      storageKey: CHANNELS_DRAFT_KEY,
      reset: () => {
        setCustomChannels([])
        setChannelOverrides({})
        setHiddenTypes([])
      },
      onReset: () => {
        setLastDraftChangeSummary(null)
      },
    })
  }

  const handlePushToGateway = useCallback(async () => {
    if (mutationsBlocked) {
      toast(mutationBlockedText, 'error')
      return
    }
    setPushLoading(true)
    try {
      const cRes = (await api.config()) as { ok?: boolean; data?: { raw?: string; parsed?: unknown }; error?: string }
      if (!cRes.ok) throw new Error(cRes.error || '拉取配置失败')
      const root = configPayloadToMergeRoot(cRes.data ?? {})
      const configCh = root.channels as Record<string, unknown> | undefined
      const errors = validateChannelsForGatewayPush(actualChannels, configCh)
      if (errors.length > 0) {
        toast(errors.join('；'), 'error')
        return
      }
      const { root: merged, skippedCustom } = mergeChannelsIntoConfigRoot(root, actualChannels, hiddenTypes)
      const raw = stringifyConfigRoot(merged)
      const setRes = (await api.configSet(raw)) as { ok?: boolean; error?: string }
      if (!setRes.ok) throw new Error(setRes.error || 'config.set 失败')
      setCustomChannels([])
      setChannelOverrides({})
      setHiddenTypes([])
      setLastDraftChangeSummary('频道配置已提交到 Gateway')
      await refresh()
      toast(
        skippedCustom.length > 0
          ? `已写入 Gateway；已跳过自定义频道：${skippedCustom.join('、')}`
          : '已写入 Gateway 并刷新频道状态',
        'success',
      )
    } catch (e) {
      toast(e instanceof Error ? e.message : '提交失败', 'error')
    } finally {
      setPushLoading(false)
    }
  }, [actualChannels, hiddenTypes, mutationsBlocked, mutationBlockedText, refresh])

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold">频道管理</h1>
          <p className="text-sm text-muted-foreground mt-1">配置和管理各平台 Bot 频道，让 AI 代理在多个平台响应消息</p>
        </div>
        <Button size="sm" disabled={mutationsBlocked} onClick={() => setEditing(createCustomChannel())}>
          <Plus className="w-4 h-4 mr-2" /> 添加自定义频道
        </Button>
      </div>

      <PanelAuditStrip
        scope="config"
        label="提交频道时的 config.set 与面板侧配置审计摘要一致；关闭后仍可在协作页事件流中查看后续推送。"
      />

      <DraftWorkspaceBanner
        title="频道页状态"
        badges={[
          { label: '远端状态读取', tone: 'runtime' },
          { label: '本地草稿', tone: 'draft' },
          { label: '可提交 Gateway', tone: 'mixed' },
        ]}
        description={
          <>
            编辑先落在本地草稿；使用下方「提交到 Gateway」将合并写入 OpenClaw 的 <code className="text-[11px]">channels.*</code>（字段名由 snake_case 转为 camelCase，如 bot_token→botToken）。含 **** 的脱敏占位不会覆盖远端已有密钥。
            侧栏「测试 / 重连」会请求 <code className="text-[11px]">channels.status</code> 并按当前频道类型解析远端状态；无 operator 权限时可能仅为快照数据。
            {hasLocalDraft ? ' 当前存在未提交的本地变更。' : ' 当前列表与网关快照一致（或已恢复）。'}
          </>
        }
        hasLocalDraft={hasLocalDraft}
        currentLimit={mutationsBlocked ? mutationBlockedText : null}
        lastChange={lastDraftChangeSummary}
        importDisabled={mutationsBlocked}
        onImport={() => void handleImportDraft()}
        onExport={handleExportDraft}
        onReset={handleResetDraft}
        resetRiskMeta="本地修改会被放弃"
        resetRiskText="再次点击将丢弃当前频道本地草稿，并恢复为 Gateway 返回的数据。"
      />

      <div className="flex flex-wrap items-center gap-2">
        <HighRiskActionButton
          variant="default"
          size="sm"
          idleLabel="提交到 Gateway"
          confirmLabel="确认写入"
          busyLabel="写入中…"
          riskLabel="配置写回"
          riskMeta="合并 channels"
          riskText={[
            '将把当前真实频道（非模板、非自定义）合并进 Gateway 配置（config.set）。',
            hiddenTypes.length > 0 ? `将对隐藏类型写入 enabled/configured=false：${hiddenTypes.join('、')}` : '当前无隐藏类型。',
            '自定义频道（custom-*）不会写入，仅在成功提示中列出跳过项。',
            '若网关校验不通过，请对照官方文档核对 channels 结构。',
          ].join('\n')}
          disabled={mutationsBlocked}
          loading={pushLoading}
          icon={<CloudUpload className="w-4 h-4" />}
          onConfirm={() => void handlePushToGateway()}
        />
        <span className="text-[11px] text-muted-foreground">
          Agent 绑定等项仅在配置里已存在对应键时才会一并写入。
        </span>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center">
              <Radio className="w-5 h-5 text-primary" />
            </div>
            <div>
              <p className="text-2xl font-bold">{actualChannels.length}</p>
              <p className="text-xs text-muted-foreground">真实频道</p>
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
              <p className="text-2xl font-bold">{templateCount}</p>
              <p className="text-xs text-muted-foreground">接入模板</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Channel grid */}
      <div>
        <h2 className="text-sm font-semibold mb-3 text-muted-foreground">已发现的频道</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 mb-6">
          {actualChannels.filter((c) => c.enabled).map((ch) => (
            <ChannelCard key={ch.id} channel={ch} onEdit={setEditing} />
          ))}
        </div>

        <h2 className="text-sm font-semibold mb-3 text-muted-foreground">未启用但已存在的频道</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 mb-6">
          {actualChannels.filter((c) => !c.enabled).map((ch) => (
            <ChannelCard key={ch.id} channel={ch} onEdit={setEditing} />
          ))}
        </div>

        <h2 className="text-sm font-semibold mb-3 text-muted-foreground">频道接入模板</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {templateChannels.map((ch) => (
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
            mutationBlocked={mutationsBlocked}
            mutationBlockedText={mutationBlockedText}
          />
        </>
      )}
    </div>
  )
}
