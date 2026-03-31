import { useState, useRef, useEffect, useCallback, useMemo } from 'react'
import { Search, Download, Pause, Play } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import { api } from '@/lib/api'

type LogLevelName = 'INFO' | 'WARN' | 'ERROR' | 'DEBUG' | 'TRACE'

type ParsedLog = {
  id: string
  subsystem: string
  level: LogLevelName
  timestamp: string
  message: string
}

const levelConfig: Record<LogLevelName, { color: string; bg: string }> = {
  INFO: { color: 'text-blue-500', bg: 'bg-blue-500/10' },
  WARN: { color: 'text-amber-500', bg: 'bg-amber-500/10' },
  ERROR: { color: 'text-rose-500', bg: 'bg-rose-500/10' },
  DEBUG: { color: 'text-gray-400', bg: 'bg-gray-500/10' },
  TRACE: { color: 'text-gray-400', bg: 'bg-gray-500/10' },
}

function normalizeLevel(raw: string | undefined): LogLevelName {
  const u = (raw ?? 'INFO').toUpperCase()
  if (u === 'INFO' || u === 'WARN' || u === 'ERROR' || u === 'DEBUG' || u === 'TRACE') return u
  return 'INFO'
}

function parseLogLine(line: string, index: number): ParsedLog | null {
  try {
    const obj = JSON.parse(line) as Record<string, unknown>
    const subRaw = obj['0']
    let subsystem = 'unknown'
    if (typeof subRaw === 'string') {
      try {
        const sub = JSON.parse(subRaw) as { subsystem?: string }
        subsystem = sub.subsystem ?? 'unknown'
      } catch {
        subsystem = 'unknown'
      }
    }
    const message =
      typeof obj['1'] === 'string' ? obj['1'] : String(obj['1'] ?? '')
    const meta = obj._meta as { logLevelName?: string; date?: string } | undefined
    const level = normalizeLevel(meta?.logLevelName)
    const timestamp =
      typeof obj.time === 'string' && obj.time
        ? obj.time
        : (meta?.date ?? '')
    return {
      id: `${index}-${timestamp}-${message.slice(0, 48)}`,
      subsystem,
      level,
      message,
      timestamp,
    }
  } catch {
    return null
  }
}

function parseLines(lines: string[] | undefined): ParsedLog[] {
  if (!lines?.length) return []
  const out: ParsedLog[] = []
  lines.forEach((line, i) => {
    const p = parseLogLine(line, i)
    if (p) out.push(p)
  })
  return out
}

export default function LiveLogs() {
  const [paused, setPaused] = useState(false)
  const [search, setSearch] = useState('')
  const [subsystemFilter, setSubsystemFilter] = useState<string>('all')
  const [levelFilter, setLevelFilter] = useState<LogLevelName | 'ALL'>('ALL')
  const [logs, setLogs] = useState<ParsedLog[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [meta, setMeta] = useState<{ file?: string; cursor?: number; size?: number }>({})
  const scrollRef = useRef<HTMLDivElement>(null)

  const fetchLogs = useCallback(async (isInitial = false) => {
    if (isInitial) setLoading(true)
    if (isInitial) setError(null)
    try {
      const data = (await api.logsTail(200)) as {
        file?: string
        cursor?: number
        size?: number
        lines?: string[]
      }
      setMeta({
        file: data.file,
        cursor: data.cursor,
        size: data.size,
      })
      setLogs(parseLines(data.lines))
      setError(null)
    } catch (e) {
      if (isInitial) {
        setError(e instanceof Error ? e.message : '加载日志失败')
        setLogs([])
      }
    } finally {
      if (isInitial) setLoading(false)
    }
  }, [])

  useEffect(() => {
    void fetchLogs(true)
  }, [fetchLogs])

  useEffect(() => {
    if (paused) return
    const id = window.setInterval(() => {
      void fetchLogs(false)
    }, 5000)
    return () => window.clearInterval(id)
  }, [paused, fetchLogs])

  const subsystems = useMemo(() => {
    const set = new Set<string>()
    logs.forEach((l) => set.add(l.subsystem))
    return Array.from(set).sort((a, b) => a.localeCompare(b))
  }, [logs])

  const filtered = useMemo(() => {
    return logs.filter((log) => {
      if (subsystemFilter !== 'all' && log.subsystem !== subsystemFilter) return false
      if (levelFilter !== 'ALL' && log.level !== levelFilter) return false
      if (search && !log.message.toLowerCase().includes(search.toLowerCase())) return false
      return true
    })
  }, [logs, subsystemFilter, levelFilter, search])

  useEffect(() => {
    if (!paused && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [filtered.length, paused])

  const handleExport = () => {
    const text = filtered
      .map((l) => `${l.timestamp}\t${l.level}\t${l.subsystem}\t${l.message}`)
      .join('\n')
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `openclaw-logs-${new Date().toISOString().slice(0, 19)}.txt`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-6 h-full flex flex-col">
      <div className="flex items-center justify-between flex-wrap gap-3 shrink-0">
        <div>
          <h1 className="text-2xl font-bold">实时日志</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Gateway 日志尾（{meta.file ? meta.file.replace(/^.*[/\\]/, '') : '—'}）
          </p>
        </div>
        <div className="flex gap-2 flex-wrap w-full sm:w-auto">
          <Button variant="outline" size="sm" className="flex-1 sm:flex-none" onClick={() => setPaused(!paused)}>
            {paused ? <Play className="w-4 h-4 mr-2" /> : <Pause className="w-4 h-4 mr-2" />}
            {paused ? '继续' : '暂停'}
          </Button>
          <Button variant="outline" size="sm" className="flex-1 sm:flex-none" onClick={handleExport} disabled={filtered.length === 0}>
            <Download className="w-4 h-4 mr-2" /> 导出
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex items-center gap-3 flex-wrap shrink-0">
        <div className="flex items-center gap-2 flex-1 min-w-[220px] max-w-sm bg-card border rounded-md px-3 py-1.5">
          <Search className="w-4 h-4 text-muted-foreground" />
          <input
            type="text"
            placeholder="搜索日志内容…"
            className="flex-1 bg-transparent text-sm outline-none"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <select
          className="h-9 px-3 rounded-md border bg-card text-sm outline-none min-w-[140px] w-full sm:w-auto"
          value={subsystemFilter}
          onChange={(e) => setSubsystemFilter(e.target.value)}
        >
          <option value="all">全部子系统</option>
          {subsystems.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>

        <div className="flex gap-1 flex-wrap">
          {(['ALL', 'INFO', 'WARN', 'ERROR', 'DEBUG', 'TRACE'] as const).map((level) => (
            <Button
              key={level}
              variant={levelFilter === level ? 'default' : 'outline'}
              size="sm"
              className="text-xs h-8"
              onClick={() => setLevelFilter(level)}
            >
              {level === 'ALL' ? '全部' : level}
            </Button>
          ))}
        </div>
      </div>

      {/* Log stream */}
      <Card className="flex-1 flex flex-col min-h-0">
        <CardHeader className="py-3 px-4 shrink-0 flex-row items-center justify-between">
          <div className="flex items-center gap-2">
            <CardTitle className="text-base">日志流</CardTitle>
            <Badge variant="secondary" className="text-[10px]">
              {loading ? '…' : filtered.length} 条
            </Badge>
          </div>
          <div className="flex items-center gap-1.5">
            {!paused && !loading && <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />}
            <span className="text-xs text-muted-foreground">
              {loading ? '加载中…' : paused ? '已暂停' : '实时更新中'}
            </span>
          </div>
        </CardHeader>
        <CardContent className="flex-1 p-0 min-h-0">
          <div ref={scrollRef} className="h-full overflow-auto font-mono text-xs">
            {loading && (
              <div className="flex items-center justify-center h-32 text-sm text-muted-foreground">
                正在拉取日志…
              </div>
            )}
            {!loading && error && (
              <div className="flex flex-col items-center justify-center gap-2 h-32 text-sm text-rose-500 px-4 text-center">
                <span>{error}</span>
                <Button size="sm" variant="outline" onClick={() => void fetchLogs(true)}>
                  重试
                </Button>
              </div>
            )}
            {!loading && !error &&
              filtered.map((log) => {
                const lc = levelConfig[log.level]
                return (
                  <div
                    key={log.id}
                    className={cn(
                      'flex flex-col sm:flex-row items-start gap-2 sm:gap-3 px-4 py-2 hover:bg-muted/50 border-b border-border/50 transition-colors',
                      log.level === 'ERROR' && 'bg-rose-500/5',
                    )}
                  >
                    <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
                      <span className="text-muted-foreground shrink-0 pt-0.5 break-all sm:w-32">{log.timestamp}</span>
                      <Badge className={cn('text-[10px] min-w-14 justify-center shrink-0', lc.bg, lc.color)}>
                        {log.level}
                      </Badge>
                      <Badge
                        variant="outline"
                        className="text-[10px] shrink-0 max-w-full sm:max-w-[180px] justify-center truncate"
                        title={log.subsystem}
                      >
                        {log.subsystem}
                      </Badge>
                    </div>
                    <span
                      className={cn(
                        'flex-1 break-all w-full',
                        log.level === 'ERROR' && 'text-rose-500',
                        log.level === 'WARN' && 'text-amber-600 dark:text-amber-400',
                        (log.level === 'DEBUG' || log.level === 'TRACE') && 'text-muted-foreground',
                      )}
                    >
                      {log.message}
                    </span>
                  </div>
                )
              })}
            {!loading && !error && filtered.length === 0 && (
              <div className="flex items-center justify-center h-32 text-sm text-muted-foreground">
                没有匹配的日志记录
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
