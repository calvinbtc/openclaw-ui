import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { coerceDisplayProvider, createEmptyProvider } from './providers-config'

describe('providers-config', () => {
  it('coerceDisplayProvider fills missing gatewayModelListTotal', () => {
    const base = createEmptyProvider()
    const partial = { ...base } as typeof base
    delete (partial as { gatewayModelListTotal?: number | null }).gatewayModelListTotal
    const out = coerceDisplayProvider(partial as typeof base)
    assert.equal(out.gatewayModelListTotal, null)
  })

  it('coerceDisplayProvider preserves explicit gatewayModelListTotal', () => {
    const base = createEmptyProvider()
    const out = coerceDisplayProvider({ ...base, gatewayModelListTotal: 42 })
    assert.equal(out.gatewayModelListTotal, 42)
  })
})
