import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { configPayloadToMergeRoot, deepClone, stringifyConfigRoot } from './config-merge-root'

describe('config-merge-root', () => {
  it('deepClone is independent', () => {
    const a = { x: 1, nested: { y: 2 } }
    const b = deepClone(a)
    b.nested.y = 99
    assert.equal(a.nested.y, 2)
  })

  it('configPayloadToMergeRoot prefers valid raw JSON', () => {
    const root = configPayloadToMergeRoot({
      raw: JSON.stringify({ models: { providers: { a: {} } }, extra: 1 }),
      parsed: { models: { providers: {} } },
    })
    assert.ok(root.models)
    assert.equal((root as { extra?: number }).extra, 1)
  })

  it('configPayloadToMergeRoot falls back to parsed', () => {
    const root = configPayloadToMergeRoot({
      raw: '{broken',
      parsed: { channels: { telegram: { enabled: true } } },
    })
    assert.ok((root as { channels?: unknown }).channels)
  })

  it('stringifyConfigRoot ends with newline', () => {
    const s = stringifyConfigRoot({ a: 1 })
    assert.ok(s.endsWith('\n'))
    assert.ok(s.includes('"a"'))
  })
})
