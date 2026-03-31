/** 按行对比两段文本，用于人设保存前摘要（不引入外部 diff 依赖）。 */

export type LineDiffRow = { type: 'equal' | 'add' | 'remove'; text: string }

function splitLines(s: string): string[] {
  if (!s) return []
  const lines = s.split('\n')
  return lines
}

/**
 * Myers 风格的简化行级 diff：适合中小体积 Markdown。
 */
export function computeLineDiff(before: string, after: string): LineDiffRow[] {
  const a = splitLines(before)
  const b = splitLines(after)
  const n = a.length
  const m = b.length
  if (n === 0 && m === 0) return []
  if (n === 0) return b.map((text) => ({ type: 'add' as const, text }))
  if (m === 0) return a.map((text) => ({ type: 'remove' as const, text }))

  const dp: number[][] = Array.from({ length: n + 1 }, () => Array(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i]![j]! =
        a[i] === b[j]
          ? 1 + dp[i + 1]![j + 1]!
          : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!)
    }
  }

  const out: LineDiffRow[] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ type: 'equal', text: a[i]! })
      i += 1
      j += 1
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
      out.push({ type: 'remove', text: a[i]! })
      i += 1
    } else {
      out.push({ type: 'add', text: b[j]! })
      j += 1
    }
  }
  while (i < n) {
    out.push({ type: 'remove', text: a[i]! })
    i += 1
  }
  while (j < m) {
    out.push({ type: 'add', text: b[j]! })
    j += 1
  }
  return out
}

export function countDiffStats(rows: LineDiffRow[]): { added: number; removed: number } {
  let added = 0
  let removed = 0
  for (const r of rows) {
    if (r.type === 'add') added += 1
    if (r.type === 'remove') removed += 1
  }
  return { added, removed }
}
