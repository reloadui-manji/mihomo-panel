import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { saveBackend } from '../src/api/backend'
import { coreVersion } from '../src/composables/coreVersion'
import { toasts } from '../src/composables/toast'
import ConfigView from '../src/views/ConfigView.vue'
import { mockFetch } from './helpers'

beforeEach(() => {
  saveBackend({ url: 'http://127.0.0.1:9090', secret: '' })
  toasts.splice(0)
  coreVersion.value = 'v1.19.0'
  vi.stubGlobal('confirm', () => true)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function button(wrapper: ReturnType<typeof mount>) {
  return wrapper.findAll('button').find((b) => b.text() === '更新核心')!
}

describe('core upgrade', () => {
  it('upgrades on the chosen channel, waits for the restart and shows the new version', async () => {
    vi.useFakeTimers()
    let upgraded = false
    let down = false
    const calls = mockFetch((call) => {
      if (call.path === '/configs') return { body: { mode: 'rule', 'log-level': 'info' } }
      if (call.path === '/upgrade') {
        upgraded = true
        down = true
        return { body: { status: 'ok' } }
      }
      if (call.path === '/version') {
        if (down) {
          down = false
          return { status: 502 }
        }
        return { body: { version: upgraded ? 'v1.19.1' : 'v1.19.0' } }
      }
      return undefined
    })
    const wrapper = mount(ConfigView)
    await flushPromises()
    const channelSelect = wrapper.findAll('select').find((s) => s.find('option[value="alpha"]').exists())!
    await channelSelect.setValue('alpha')
    await button(wrapper).trigger('click')
    await flushPromises()

    const upgrade = calls.find((c) => c.path === '/upgrade')!
    expect(upgrade.method).toBe('POST')
    expect(upgrade.search.get('channel')).toBe('alpha')
    expect(upgrade.search.has('force')).toBe(false)
    expect(wrapper.text()).toContain('核心正在重启')

    await vi.advanceTimersByTimeAsync(4100)
    await flushPromises()
    expect(coreVersion.value).toBe('v1.19.1')
    expect(toasts.map((t) => t.text)).toContain('已更新到 mihomo v1.19.1')
  })

  it('says so when the core is already the newest', async () => {
    mockFetch((call) => {
      if (call.path === '/configs') return { body: { mode: 'rule' } }
      if (call.path === '/upgrade')
        return { status: 500, body: { message: 'update error: already using latest version v1.19.0' } }
      return undefined
    })
    const wrapper = mount(ConfigView)
    await flushPromises()
    await button(wrapper).trigger('click')
    await flushPromises()
    expect(toasts.map((t) => t.text)).toEqual(['已经是最新版本 v1.19.0，不需要更新'])
  })
})
