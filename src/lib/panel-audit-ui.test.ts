import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  PANEL_AUDIT_SCOPE_LABEL_ZH,
  PANEL_AUDIT_SCOPE_ORDER,
  panelAuditScopeLabelZh,
  truncatePanelAuditOneLine,
} from './panel-audit-ui'

describe('panel-audit-ui', () => {
  it('panelAuditScopeLabelZh maps known scopes', () => {
    assert.equal(panelAuditScopeLabelZh('config'), '配置')
    assert.equal(panelAuditScopeLabelZh('session'), '会话')
    assert.equal(panelAuditScopeLabelZh('rpc'), 'RPC')
  })

  it('panelAuditScopeLabelZh falls back to raw string', () => {
    assert.equal(panelAuditScopeLabelZh('unknown_scope'), 'unknown_scope')
    assert.equal(panelAuditScopeLabelZh(''), '')
  })

  it('PANEL_AUDIT_SCOPE_ORDER covers all label keys', () => {
    const keys = new Set(Object.keys(PANEL_AUDIT_SCOPE_LABEL_ZH))
    for (const s of PANEL_AUDIT_SCOPE_ORDER) {
      assert.ok(keys.has(s), `order entry ${s} missing from LABEL_ZH`)
    }
    assert.equal(PANEL_AUDIT_SCOPE_ORDER.length, keys.size)
  })

  it('truncatePanelAuditOneLine respects max', () => {
    assert.equal(truncatePanelAuditOneLine('abc', 10), 'abc')
    assert.equal(truncatePanelAuditOneLine('abcdefghijkl', 5), 'abcd…')
  })
})
