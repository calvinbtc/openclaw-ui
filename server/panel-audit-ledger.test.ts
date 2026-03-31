import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { readAuditLedger, sanitizeAuditExtra } from './panel-audit-ledger'

describe('panel-audit-ledger', () => {
  it('sanitizeAuditExtra redacts sensitive keys', () => {
    const out = sanitizeAuditExtra({ token: 'secret', safe: 'ok' })
    assert.ok(out)
    assert.match(String(out.token), /redacted/i)
    assert.equal(out.safe, 'ok')
  })

  it('sanitizeAuditExtra returns undefined for empty', () => {
    assert.equal(sanitizeAuditExtra(undefined), undefined)
    assert.equal(sanitizeAuditExtra({}), undefined)
  })
})

describe('panel-audit-ledger readAuditLedger', () => {
  let prevPath: string | undefined
  let tmpDir: string
  let ledgerFile: string

  beforeEach(() => {
    prevPath = process.env.PANEL_AUDIT_LEDGER_PATH
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-audit-'))
    ledgerFile = path.join(tmpDir, 'audit.jsonl')
    process.env.PANEL_AUDIT_LEDGER_PATH = ledgerFile
    const rows = [
      { schemaVersion: 1, ts: 100, source: 'panel-node', scope: 'usage', level: 'info', title: 'a', detail: 'd1' },
      { schemaVersion: 1, ts: 200, source: 'panel-node', scope: 'config', level: 'danger', title: 'b', detail: 'd2' },
      { schemaVersion: 1, ts: 300, source: 'panel-node', scope: 'usage', level: 'warning', title: 'c', detail: 'd3' },
    ]
    fs.writeFileSync(ledgerFile, rows.map((r) => JSON.stringify(r)).join('\n'), 'utf8')
  })

  afterEach(() => {
    if (prevPath !== undefined) process.env.PANEL_AUDIT_LEDGER_PATH = prevPath
    else delete process.env.PANEL_AUDIT_LEDGER_PATH
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    } catch {
      /* ignore */
    }
  })

  it('returns newest first up to limit', () => {
    const rows = readAuditLedger({ limit: 10 })
    assert.equal(rows.length, 3)
    assert.equal(rows[0].ts, 300)
    assert.equal(rows[2].ts, 100)
  })

  it('filters by scope', () => {
    const rows = readAuditLedger({ limit: 10, scope: 'config' })
    assert.equal(rows.length, 1)
    assert.equal(rows[0].title, 'b')
  })

  it('filters by level', () => {
    const rows = readAuditLedger({ limit: 10, level: 'info' })
    assert.equal(rows.length, 1)
    assert.equal(rows[0].title, 'a')
  })

  it('combines scope and level', () => {
    const rows = readAuditLedger({ limit: 10, scope: 'usage', level: 'warning' })
    assert.equal(rows.length, 1)
    assert.equal(rows[0].title, 'c')
  })
})
