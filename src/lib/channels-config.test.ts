import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { deriveChannelStatusFromGatewayRaw } from './channels-config'

describe('channels-config', () => {
  it('deriveChannelStatusFromGatewayRaw handles lastError', () => {
    assert.equal(
      deriveChannelStatusFromGatewayRaw({ lastError: 'x', running: true }),
      'error',
    )
  })

  it('deriveChannelStatusFromGatewayRaw prefers running when no error', () => {
    assert.equal(deriveChannelStatusFromGatewayRaw({ running: true }), 'connected')
  })

  it('deriveChannelStatusFromGatewayRaw defaults to disconnected', () => {
    assert.equal(deriveChannelStatusFromGatewayRaw({ configured: true }), 'disconnected')
    assert.equal(deriveChannelStatusFromGatewayRaw(null), 'disconnected')
    assert.equal(deriveChannelStatusFromGatewayRaw(undefined), 'disconnected')
  })
})
