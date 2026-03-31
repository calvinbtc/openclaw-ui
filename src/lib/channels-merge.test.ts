import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { validateChannelsForGatewayPush } from './channels-merge'
import type { ChannelConfig } from './channels-config'

function ch(p: Partial<ChannelConfig>): ChannelConfig {
  return {
    id: 'c1',
    type: 'telegram',
    name: 'TG',
    icon: '✈️',
    color: 'bg-sky-500/10',
    description: 'd',
    enabled: false,
    status: 'disconnected',
    accounts: [],
    messageCount24h: 0,
    fields: [
      { key: 'bot_token', label: 'Token', type: 'password', value: '', required: true },
    ],
    template: false,
    ...p,
  }
}

describe('channels-merge', () => {
  it('validateChannelsForGatewayPush skips template and custom', () => {
    const errs = validateChannelsForGatewayPush(
      [
        ch({ template: true, name: '', enabled: true }),
        ch({ custom: true, type: 'custom-1', name: '', enabled: true }),
      ],
      {},
    )
    assert.equal(errs.length, 0)
  })

  it('validateChannelsForGatewayPush requires fields when enabled', () => {
    const errs = validateChannelsForGatewayPush([ch({ enabled: true, name: 'X' })], {})
    assert.ok(errs.some((e) => e.includes('缺少')))
  })

  it('validateChannelsForGatewayPush flags masked secret without prev config', () => {
    const errs = validateChannelsForGatewayPush(
      [
        ch({
          enabled: true,
          name: 'X',
          fields: [{ key: 'bot_token', label: 'Token', type: 'password', value: '****', required: true }],
        }),
      ],
      { telegram: {} },
    )
    assert.ok(errs.some((e) => e.includes('脱敏')))
  })
})
