import fs from 'fs'
import path from 'path'

const DATA_DIR = '.openclaw-panel'
const POLICY_FILE = 'operation-policy.json'

export interface PanelOperationPolicy {
  readOnly: boolean
  allowMutations: boolean
}

export const DEFAULT_PANEL_OPERATION_POLICY: PanelOperationPolicy = {
  readOnly: false,
  allowMutations: true,
}

function filePath(): string {
  return path.join(DATA_DIR, POLICY_FILE)
}

export function readPanelOperationPolicy(): PanelOperationPolicy {
  try {
    const p = filePath()
    if (!fs.existsSync(p)) return DEFAULT_PANEL_OPERATION_POLICY
    const raw = JSON.parse(fs.readFileSync(p, 'utf-8')) as Partial<PanelOperationPolicy>
    return {
      readOnly: raw.readOnly ?? DEFAULT_PANEL_OPERATION_POLICY.readOnly,
      allowMutations: raw.allowMutations ?? DEFAULT_PANEL_OPERATION_POLICY.allowMutations,
    }
  } catch {
    return DEFAULT_PANEL_OPERATION_POLICY
  }
}

export function writePanelOperationPolicy(policy: PanelOperationPolicy): PanelOperationPolicy {
  const normalized: PanelOperationPolicy = {
    readOnly: !!policy.readOnly,
    allowMutations: !!policy.allowMutations,
  }
  fs.mkdirSync(DATA_DIR, { recursive: true })
  fs.writeFileSync(filePath(), JSON.stringify(normalized, null, 2), 'utf-8')
  return normalized
}
