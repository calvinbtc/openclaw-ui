import type { AgentFileEntry } from '@/lib/agent-file-types'
import { cn } from '@/lib/utils'

interface AgentPersonaFileSelectorProps {
  fileNames: string[]
  /** 来自网关列表的元信息（可为空） */
  fileMeta?: AgentFileEntry[]
  value: string
  onChange: (fileName: string) => void
  disabled?: boolean
  className?: string
}

function metaFor(files: AgentFileEntry[] | undefined, name: string): AgentFileEntry | undefined {
  return files?.find((f) => f.name === name)
}

export function AgentPersonaFileSelector({
  fileNames,
  fileMeta,
  value,
  onChange,
  disabled,
  className,
}: AgentPersonaFileSelectorProps) {
  if (fileNames.length === 0) return null

  return (
    <div className={cn('space-y-1', className)}>
      <label className="text-[11px] text-muted-foreground">人设文件</label>
      <select
        className="w-full h-9 px-3 rounded-md border bg-background text-sm outline-none focus:ring-2 focus:ring-primary/50 disabled:opacity-50"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      >
        {fileNames.map((name) => {
          const m = metaFor(fileMeta, name)
          const hint = m?.exists === false || m?.missing ? '（远端缺失，保存将创建）' : ''
          return (
            <option key={name} value={name}>
              {name}
              {hint}
            </option>
          )
        })}
      </select>
    </div>
  )
}
