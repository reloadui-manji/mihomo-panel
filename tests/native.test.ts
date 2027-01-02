import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'

// Pretend to run inside the Android app with a fake native plugin.
const plugin = vi.hoisted(() => {
  const listeners: ((event: Record<string, unknown>) => void)[] = []
  return {
    listeners,
    check: vi.fn(),
    install: vi.fn(),
    request: vi.fn(),
    cancel: vi.fn(async () => {}),
    wsOpen: vi.fn(async (_options: { id: string; url: string; fingerprint?: string }) => {}),
    wsClose: vi.fn(async () => {}),
    saveText: vi.fn(async () => ({ saved: true })),
    addListener: vi.fn(async (_event: string, listener: (event: Record<string, unknown>) => void) => {
      listeners.push(listener)
      return { remove: async () => {} }
    }),
  }
})

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true },
  registerPlugin: () => plugin,
}))

import { activeBackend, backends, exportBackends, importBackends, removeBackend, saveBackend } from '../src/api/backend'
import { ApiCertificateError, openStream, request } from '../src/api/client'
import { appUpdateStatus, checkAppUpdate, watchAppUpdates } from '../src/composables/appUpdate'
import { settings } from '../src/composables/settings'
import { toasts } from '../src/composables/toast'
import ConfigView from '../src/views/ConfigView.vue'
import ConnectionsView from '../src/views/ConnectionsView.vue'
import SetupView from '../src/views/SetupView.vue'

const FP = 'AA:BB:CC'

function untrusted(changed = false) {
  return Object.assign(new Error('证书不受信任'), { code: 'UNTRUSTED_CERT', data: { fingerprint: FP, changed } })
}

beforeEach(() => {
  while (backends.value.length) removeBackend(0)
  plugin.request.mockReset()
  plugin.check.mockReset()
  plugin.install.mockReset()
  plugin.wsOpen.mockClear()
  toasts.splice(0)
})

afterEach(() => {
  settings.autoCheckAppUpdate = true
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('Android app updates', () => {
  it('checks without a backend, respects dismissal and throttles foreground checks', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2035-01-01'))
    const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true)
    vi.stubGlobal('confirm', confirm)
    plugin.check.mockResolvedValue({ current: '0.1.0.9', latest: '0.1.0.10', needsPermission: true })
    const wrapper = mount({ setup: watchAppUpdates, template: '<div />' })
    await flushPromises()
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('0.1.0.10'))
    expect(plugin.install).not.toHaveBeenCalled()
    document.dispatchEvent(new Event('visibilitychange'))
    expect(plugin.check).toHaveBeenCalledTimes(1)
    vi.setSystemTime(new Date('2035-01-02'))
    document.dispatchEvent(new Event('visibilitychange'))
    await flushPromises()
    expect(plugin.install).toHaveBeenCalledTimes(1)
    expect(plugin.request).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('allows manual checks with auto checks off and reports the installed version', async () => {
    settings.autoCheckAppUpdate = false
    await checkAppUpdate(true)
    expect(plugin.check).not.toHaveBeenCalled()
    saveBackend({ url: 'https://example.invalid', secret: 'private' })
    plugin.request.mockResolvedValue({ status: 200, body: '{"mode":"rule"}' })
    plugin.check.mockResolvedValue({ current: '0.1.0.21' })
    const wrapper = mount(ConfigView)
    await flushPromises()
    await wrapper.findAll('button').find((b) => b.text() === '检查应用更新')!.trigger('click')
    await flushPromises()
    expect(plugin.check).toHaveBeenCalledExactlyOnceWith()
    expect(plugin.install).not.toHaveBeenCalled()
    expect(toasts[0].text).toContain('已是最新版本 v0.1.0.21')
    wrapper.unmount()
  })

  it('prevents parallel downloads and recovers after an install error', async () => {
    vi.stubGlobal('confirm', () => true)
    plugin.check.mockResolvedValue({ current: '1.0', latest: '1.1' })
    plugin.install.mockRejectedValue(new Error('安装包签名与当前应用不一致'))
    await Promise.all([checkAppUpdate(), checkAppUpdate()])
    expect(plugin.install).toHaveBeenCalledTimes(1)
    expect(toasts[0].text).toContain('签名')
    expect(appUpdateStatus.value).toBe('idle')
  })
})

describe('native transport', () => {
  it('sends requests through the plugin with the confirmed fingerprint', async () => {
    saveBackend({ url: 'https://10.0.0.1:9090', secret: 's3cret', fingerprint: FP })
    plugin.request.mockResolvedValue({ status: 200, body: '{"version":"v1.20.0"}' })
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)

    await expect(request('/version')).resolves.toEqual({ version: 'v1.20.0' })
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(plugin.request).toHaveBeenCalledWith({
      url: 'https://10.0.0.1:9090/version',
      method: 'GET',
      headers: { Authorization: 'Bearer s3cret' },
      body: undefined,
      fingerprint: FP,
    })
  })

  it('turns an untrusted certificate into an error that carries the fingerprint', async () => {
    saveBackend({ url: 'https://10.0.0.1:9090', secret: '' })
    plugin.request.mockRejectedValue(untrusted(true))
    const error = await request('/version').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiCertificateError)
    expect(error).toMatchObject({ fingerprint: FP, changed: true })
  })

  it('reports HTTP errors from native responses', async () => {
    saveBackend({ url: 'http://10.0.0.1:9090', secret: '' })
    plugin.request.mockResolvedValue({ status: 401, body: '' })
    await expect(request('/version')).rejects.toThrow('密钥不正确')
  })

  it('cancels a pending native call with the same request id', async () => {
    saveBackend({ url: 'https://box', secret: '' })
    const controller = new AbortController()
    plugin.request.mockRejectedValue(new Error('cancelled'))
    const pending = request('/version', { signal: controller.signal })
    controller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    const { id } = plugin.request.mock.calls[0][0]
    expect(id).toBeTruthy()
    expect(plugin.cancel).toHaveBeenCalledWith({ id })
  })

  it('never opens a socket closed before listener registration', async () => {
    saveBackend({ url: 'https://box', secret: '' })
    openStream('/traffic').close()
    await flushPromises()
    expect(plugin.wsOpen).not.toHaveBeenCalled()
  })

  it('pauses retries after a certificate change until a new fingerprint is saved', async () => {
    vi.useFakeTimers()
    saveBackend({ url: 'https://box', secret: '', fingerprint: 'old' })
    await flushPromises()
    const wrapper = mount(ConnectionsView)
    await flushPromises()
    const [{ id }] = plugin.wsOpen.mock.calls[0]
    for (const listener of plugin.listeners) listener({ id, type: 'close', fingerprint: FP, changed: true })
    expect(toasts[0].text).toContain('证书和上次确认的不一样')
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(30_000)
    expect(wrapper.text()).toContain('核对证书指纹')
    expect(plugin.wsOpen).toHaveBeenCalledTimes(1)
    saveBackend({ url: 'https://box', secret: '', fingerprint: FP })
    await flushPromises()
    expect(plugin.wsOpen.mock.calls[1][0].fingerprint).toBe(FP)
    wrapper.unmount()
  })

  it('opens streams natively and delivers their frames', async () => {
    saveBackend({ url: 'https://10.0.0.1:9090', secret: 'k', fingerprint: FP })
    const socket = openStream('/traffic')
    const frames: unknown[] = []
    let closed = false
    socket.onmessage = (event) => frames.push(event.data)
    socket.onclose = () => (closed = true)
    await flushPromises()

    const [{ id, url, fingerprint }] = plugin.wsOpen.mock.calls.at(-1)!
    expect(url).toBe('wss://10.0.0.1:9090/traffic?token=k')
    expect(fingerprint).toBe(FP)
    for (const listener of plugin.listeners) listener({ id, type: 'message', data: '{"up":1}' })
    for (const listener of plugin.listeners) listener({ id, type: 'close' })
    expect(frames).toEqual(['{"up":1}'])
    expect(closed).toBe(true)
  })

  it('keeps fingerprints through export and import', () => {
    saveBackend({ url: 'https://10.0.0.1:9090', secret: 'a', fingerprint: FP })
    const file = exportBackends()
    removeBackend(0)
    importBackends(file)
    expect(backends.value[0]).toEqual({ url: 'https://10.0.0.1:9090', secret: 'a', fingerprint: FP })
  })
})

describe('SetupView in the app', () => {
  async function mountSetup() {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: { template: '<div />' } },
        { path: '/setup', component: SetupView },
      ],
    })
    await router.push('/setup')
    const wrapper = mount(SetupView, { global: { plugins: [router] } })
    await wrapper.find('input').setValue('https://10.0.0.1:9090')
    return wrapper
  }

  it('asks to confirm an untrusted certificate, then saves its fingerprint', async () => {
    plugin.request
      .mockRejectedValueOnce(untrusted())
      .mockResolvedValueOnce({ status: 200, body: '{"version":"v1.20.0"}' })
    const confirmSpy = vi.fn(() => true)
    vi.stubGlobal('confirm', confirmSpy)

    const wrapper = await mountSetup()
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(String(confirmSpy.mock.calls[0])).toContain(FP)
    expect(plugin.request.mock.calls[1][0]).toMatchObject({ fingerprint: FP })
    expect(activeBackend.value).toMatchObject({ url: 'https://10.0.0.1:9090', fingerprint: FP })
    wrapper.unmount()
  })

  it('does not connect when the certificate is not confirmed', async () => {
    plugin.request.mockRejectedValueOnce(untrusted())
    vi.stubGlobal('confirm', vi.fn(() => false))

    const wrapper = await mountSetup()
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(plugin.request).toHaveBeenCalledTimes(1)
    expect(backends.value).toHaveLength(0)
    expect(wrapper.text()).toContain('没有确认证书')
    wrapper.unmount()
  })

  it('does not show the browser new-tab certificate hint inside the Android app', async () => {
    plugin.request.mockRejectedValueOnce(new Error('network error'))

    const wrapper = await mountSetup()
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(wrapper.find('.cert-help').exists()).toBe(false)
    wrapper.unmount()
  })
})
