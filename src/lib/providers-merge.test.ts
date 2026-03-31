import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { validateProvidersForGatewayPush } from './providers-merge'
import type { DisplayProvider } from './providers-config'

function prov(p: Partial<DisplayProvider>): DisplayProvider {
  return {
    id: 'p1',
    name: 'Test',
    type: 'OpenAI 兼容',
    apiBase: 'https://api.example.com/v1',
    apiKeyMasked: 'sk-****',
    apiKeyPlain: 'sk-real',
    apiKeyRedacted: false,
    defaultModel: 'm',
    models: ['m'],
    status: 'connected',
    latency: null,
    successRate: null,
    gatewayModelListTotal: null,
    isDefaultProvider: false,
    ...p,
  }
}

describe('providers-merge', () => {
  it('validateProvidersForGatewayPush rejects empty name', () => {
    const errs = validateProvidersForGatewayPush([prov({ name: '  ' })])
    assert.ok(errs.some((e) => e.includes('名称不能为空')))
  })

  it('validateProvidersForGatewayPush rejects bad URL', () => {
    const errs = validateProvidersForGatewayPush([prov({ apiBase: 'ftp://x' })])
    assert.ok(errs.some((e) => e.includes('http')))
  })

  it('validateProvidersForGatewayPush accepts minimal valid row', () => {
    const errs = validateProvidersForGatewayPush([prov({})])
    assert.equal(errs.length, 0)
  })
})
