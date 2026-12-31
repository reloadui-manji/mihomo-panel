import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { saveBackend } from '../src/api/backend'
import { coreVersion } from '../src/composables/coreVersion'
import { resetSettings, settings } from '../src/composables/settings'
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
  resetSettings()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function button(wrapper: ReturnType<typeof mount>) {
  return wrapper.findAll('button').find((b) => b.text() === '更新核心')!
}

describe('core upgrade', () => {
  it('stops polling after leaving the page and never reports the next backend as upgraded', async () => {
    vi.useFakeTimers()
    const calls = mockFetch(({ path }) => {
      if (path === '/configs') return { body: { mode: 'rule' } }
      if (path === '/version') return { body: { version: 'another core' } }
    })
    const wrapper = mount(ConfigView)
    await flushPromises()
    expect(wrapper.text()).not.toContain('检查应用更新')
    await button(wrapper).trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('核心正在重启')
    wrapper.unmount()
    saveBackend({ url: 'http://other', secret: '' })
    await vi.advanceTimersByTimeAsync(95_000)
    expect(calls.map((c) => c.path)).toEqual(['/configs', '/upgrade'])
    expect(coreVersion.value).toBe('v1.19.0')
  })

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

describe('running config', () => {
  const config = { mode: 'rule', 'log-level': 'info', 'mixed-port': 7890, tun: { enable: false } }

  it('can retry the initial load and does not reload during a restart', async () => {
    let failed = true
    const calls = mockFetch(() => failed ? { status: 502 } : { body: config })
    const wrapper = mount(ConfigView)
    await flushPromises()
    failed = false
    await wrapper.get('.empty button').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('代理模式')
    await wrapper.get('.actions .danger').trigger('click')
    await flushPromises()
    expect(calls.map((c) => c.path)).toEqual(['/configs', '/configs', '/restart'])
  })

  it('validates ports before applying and never persists empty timeouts', async () => {
    const calls = mockFetch(() => ({ body: config }))
    const wrapper = mount(ConfigView)
    await flushPromises()
    const port = wrapper.get('input[aria-label="混合端口"]')
    const timeout = wrapper.get('input[step="500"]')
    const apply = wrapper.get('.inline button')
    for (const value of ['', '-1', '1.5', '65536']) {
      await port.setValue(value)
      expect(apply.element.hasAttribute('disabled')).toBe(true)
    }
    await port.setValue('0')
    await apply.trigger('click')
    await flushPromises()
    expect(calls.filter((c) => c.method === 'PATCH').map((c) => c.body)).toEqual([{ 'mixed-port': 0 }])
    await timeout.setValue('2500')
    expect(settings.testTimeout).toBe(2500)
    await timeout.setValue('')
    expect(settings.testTimeout).toBe(5000)
    expect(JSON.parse(localStorage.getItem('mihomo-panel:settings')!).testTimeout).toBe(5000)
  })

  it('edits HTTP, SOCKS, Redir and TProxy ports, sending only changed values', async () => {
    const state = { ...config, 'socks-port': 7891 }
    const calls = mockFetch(({ method, body }) => {
      if (method === 'PATCH') Object.assign(state, body)
      return { body: { ...state } }
    })
    const wrapper = mount(ConfigView)
    await flushPromises()
    const http = wrapper.get('input[aria-label="HTTP 端口"]')
    const socks = wrapper.get('input[aria-label="SOCKS 端口"]')
    const redir = wrapper.get('input[aria-label="Redir 端口"]')
    const tproxy = wrapper.get('input[aria-label="TProxy 端口"]')
    const apply = wrapper.get('.other-ports button')

    expect((http.element as HTMLInputElement).value).toBe('0')
    expect((socks.element as HTMLInputElement).value).toBe('7891')
    expect((redir.element as HTMLInputElement).value).toBe('0')
    expect((tproxy.element as HTMLInputElement).value).toBe('0')
    expect(apply.element.hasAttribute('disabled')).toBe(true)

    await socks.setValue('7892')
    expect(apply.element.hasAttribute('disabled')).toBe(false)
    for (const value of ['', '-1', '1.5', '65536']) {
      await http.setValue(value)
      expect(http.attributes('aria-invalid')).toBe('true')
      expect(apply.element.hasAttribute('disabled')).toBe(true)
    }
    await http.setValue('7890')
    await redir.setValue('7893')
    await tproxy.setValue('7894')
    await apply.trigger('click')
    await flushPromises()

    expect(calls.filter((c) => c.method === 'PATCH').map((c) => c.body)).toEqual([
      { port: 7890, 'socks-port': 7892, 'redir-port': 7893, 'tproxy-port': 7894 },
    ])
    expect(apply.element.hasAttribute('disabled')).toBe(true)

    await socks.setValue('0')
    await apply.trigger('click')
    await flushPromises()
    expect(calls.filter((c) => c.method === 'PATCH').map((c) => c.body).at(-1)).toEqual({ 'socks-port': 0 })
  })

  it('restores other ports from the core when PATCH fails', async () => {
    mockFetch(({ method }) => (method === 'PATCH' ? { status: 400 } : { body: { ...config, 'socks-port': 7891 } }))
    const wrapper = mount(ConfigView)
    await flushPromises()
    const socks = wrapper.get('input[aria-label="SOCKS 端口"]')
    await socks.setValue('7999')
    await wrapper.get('.other-ports button').trigger('click')
    await flushPromises()
    expect((socks.element as HTMLInputElement).value).toBe('7891')
  })

  it('rolls rejected toggles and log levels back to the loaded values', async () => {
    mockFetch(({ method }) => method === 'PATCH' ? { status: 403 } : { body: config })
    const wrapper = mount(ConfigView)
    await flushPromises()
    for (const box of wrapper.findAll('section:first-of-type input[type=checkbox]')) {
      await box.setValue(true)
      await flushPromises()
      expect((box.element as HTMLInputElement).checked).toBe(false)
    }
    const level = wrapper.get('select')
    await level.setValue('debug')
    await flushPromises()
    expect(level.element.value).toBe('info')
  })
})
