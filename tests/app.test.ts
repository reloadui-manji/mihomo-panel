import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { defineComponent, h } from 'vue'
import { version as packageVersion } from '../package.json'
import App from '../src/App.vue'
import { activeBackend, backends, removeBackend, saveBackend, selectBackend } from '../src/api/backend'
import { stopLogs } from '../src/composables/logs'
import { toasts } from '../src/composables/toast'
import SetupView from '../src/views/SetupView.vue'
import { FakeSocket, installFakeSocket, mockFetch } from './helpers'

enableAutoUnmount(afterEach)

const Page = defineComponent({ render: () => h('div', 'page') })

function makeRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'overview', component: Page },
      { path: '/setup', name: 'setup', component: Page },
    ],
  })
}

beforeEach(() => {
  while (backends.value.length) removeBackend(0)
  toasts.splice(0)
  installFakeSocket()
  saveBackend({ url: 'http://10.0.0.1:9090', secret: '' })
  saveBackend({ url: 'http://10.0.0.2:9090', secret: '' })
  selectBackend(0)
})

afterEach(() => {
  stopLogs()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it('shows the build version before connecting a backend', async () => {
  while (backends.value.length) removeBackend(0)
  vi.stubEnv('VITE_PANEL_VERSION', 'v0.1.0.42')
  const router = makeRouter()
  await router.push('/setup')
  const wrapper = mount(App, { global: { plugins: [router] } })
  expect(wrapper.get('.brand small').text()).toBe('v0.1.0.42')
})

describe('sidebar backend switcher', () => {
  it('does not reconnect when deleting a backend before the active one', async () => {
    const calls = mockFetch(() => ({ body: { version: 'v1' } }))
    const router = makeRouter()
    selectBackend(1)
    await router.push('/')
    mount(App, { global: { plugins: [router] } })
    await flushPromises()
    const socket = FakeSocket.last('/logs')
    removeBackend(0)
    await flushPromises()
    expect(socket.closed).toBe(false)
    expect(calls).toHaveLength(1)
  })

  it('starts one version check and one log stream when prefilled just before mount', async () => {
    const calls = mockFetch(() => ({ body: { version: 'v1' } }))
    const router = makeRouter()
    await router.push('/')
    saveBackend({ ...activeBackend.value!, secret: 'prefilled' })
    mount(App, { global: { plugins: [router] } })
    await flushPromises()
    expect(calls.map((c) => c.path)).toEqual(['/version'])
    expect(FakeSocket.instances).toHaveLength(1)
  })

  it('ignores an old version response and reconnects when credentials change', async () => {
    let resolveOld!: (r: Response) => void
    const slow = new Promise<Response>((resolve) => (resolveOld = resolve))
    const fetch = vi.fn(async () => Response.json({ version: 'new' })).mockReturnValueOnce(slow)
    vi.stubGlobal('fetch', fetch)
    const router = makeRouter()
    await router.push('/')
    const wrapper = mount(App, { global: { plugins: [router] } })
    await flushPromises()
    selectBackend(1)
    await flushPromises()
    resolveOld(Response.json({ version: 'old' }))
    await flushPromises()
    expect(wrapper.find('.backend.active').text()).toContain('mihomo new')

    const old = FakeSocket.last('/logs')
    saveBackend({ ...activeBackend.value!, secret: 'fixed' })
    await flushPromises()
    const current = FakeSocket.last('/logs')
    expect(old.closed).toBe(true)
    expect(new URL(current.url).searchParams.get('token')).toBe('fixed')
    saveBackend({ ...activeBackend.value!, fingerprint: 'AA:BB' })
    await flushPromises()
    expect(current.closed).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(4)
  })

  it('lists saved backends and switches with one click', async () => {
    vi.stubEnv('VITE_PANEL_VERSION', undefined)
    mockFetch((call) => (call.path === '/version' ? { body: { version: 'v1.19.0' } } : undefined))
    const router = makeRouter()
    await router.push('/')
    const wrapper = mount(App, { global: { plugins: [router] } })
    await flushPromises()

    const buttons = wrapper.findAll('.backends button.backend')
    expect(buttons.map((b) => b.find('.backend-text span').text())).toEqual(['10.0.0.1:9090', '10.0.0.2:9090'])
    expect(buttons[0].classes()).toContain('active')
    expect(wrapper.get('.brand small').text()).toBe(`v${packageVersion}`)
    expect(buttons[0].text()).toContain('mihomo v1.19.0')

    await buttons[1].trigger('click')
    await flushPromises()
    expect(activeBackend.value?.url).toBe('http://10.0.0.2:9090')
    expect(wrapper.findAll('.backends button.backend')[1].classes()).toContain('active')
  })

  it('leaves the setup page after switching', async () => {
    mockFetch(() => ({ body: { version: 'v1.19.0' } }))
    const router = makeRouter()
    await router.push('/setup')
    const wrapper = mount(App, { global: { plugins: [router] } })
    await flushPromises()
    await wrapper.findAll('.backends button.backend')[1].trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('overview')
  })
})

describe('browser HTTPS certificate trust flow', () => {
  class BlockedSocket {
    onopen: (() => void) | null = null
    onmessage: ((e: { data: string }) => void) | null = null
    onclose: (() => void) | null = null
    close() {}
  }

  it('shows a new-tab trust banner for unreachable HTTPS backends and recovers on retry or tab return', async () => {
    vi.stubGlobal('WebSocket', BlockedSocket)
    saveBackend({ url: 'https://172.21.0.1:9443', secret: '' })

    let mounts = 0
    const CountingPage = defineComponent({
      setup() {
        mounts++
        return () => h('div', `page-${mounts}`)
      },
    })
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', name: 'overview', component: CountingPage },
        { path: '/setup', name: 'setup', component: SetupView },
      ],
    })
    await router.push('/')

    let trusted = false
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        if (!trusted) throw new TypeError('Failed to fetch')
        return Response.json({ version: 'v1.20.0' })
      }),
    )

    const wrapper = mount(App, { global: { plugins: [router] } })
    await flushPromises()

    const link = wrapper.get('.cert-banner a')
    expect(link.attributes('href')).toBe('https://172.21.0.1:9443')
    expect(link.attributes('target')).toBe('_blank')
    expect(link.attributes('rel')).toBe('noopener noreferrer')
    expect(mounts).toBe(1)

    // Hidden on /setup because SetupView renders its own inline guidance.
    await router.push('/setup')
    await flushPromises()
    expect(wrapper.find('.cert-banner').exists()).toBe(false)

    await router.push('/')
    await flushPromises()
    expect(wrapper.find('.cert-banner').exists()).toBe(true)

    // Retrying while still untrusted keeps the banner and gives feedback.
    await wrapper.get('.cert-banner button').trigger('click')
    await flushPromises()
    expect(wrapper.find('.cert-banner').exists()).toBe(true)
    expect(toasts.at(-1)?.text).toContain('仍无法连接到 https://172.21.0.1:9443')

    // Trusting the certificate and clicking retry clears the banner and remounts the page.
    trusted = true
    const beforeRetry = mounts
    await wrapper.get('.cert-banner button').trigger('click')
    await flushPromises()
    expect(wrapper.find('.cert-banner').exists()).toBe(false)
    expect(wrapper.get('.backend.active').text()).toContain('mihomo v1.20.0')
    expect(mounts).toBe(beforeRetry + 1)
  })

  it('automatically recovers when returning to the tab after trusting the certificate', async () => {
    vi.stubGlobal('WebSocket', BlockedSocket)
    saveBackend({ url: 'https://172.21.0.1:9443', secret: '' })

    let mounts = 0
    const CountingPage = defineComponent({
      setup() {
        mounts++
        return () => h('div', `page-${mounts}`)
      },
    })
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', name: 'overview', component: CountingPage },
        { path: '/setup', name: 'setup', component: Page },
      ],
    })
    await router.push('/')

    let trusted = false
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        if (!trusted) throw new TypeError('Failed to fetch')
        return Response.json({ version: 'v1.20.1' })
      }),
    )

    const wrapper = mount(App, { global: { plugins: [router] } })
    await flushPromises()
    expect(wrapper.find('.cert-banner').exists()).toBe(true)

    trusted = true
    document.dispatchEvent(new Event('visibilitychange'))
    await flushPromises()
    expect(wrapper.find('.cert-banner').exists()).toBe(false)
    expect(wrapper.get('.backend.active').text()).toContain('mihomo v1.20.1')
    expect(mounts).toBe(2)
  })

  it('does not show the HTTPS certificate banner for HTTP errors or plain HTTP backends', async () => {
    vi.stubGlobal('WebSocket', BlockedSocket)
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    const router = makeRouter()
    await router.push('/')
    const wrapper = mount(App, { global: { plugins: [router] } })
    await flushPromises()
    expect(wrapper.find('.cert-banner').exists()).toBe(false)

    saveBackend({ url: 'https://172.21.0.1:9443', secret: 'wrong' })
    mockFetch(() => ({ status: 401, body: {} }))
    await flushPromises()
    expect(wrapper.find('.cert-banner').exists()).toBe(false)
  })

  it('shows and clears the browser certificate hint in SetupView', async () => {
    while (backends.value.length) removeBackend(0)
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: Page },
        { path: '/setup', component: SetupView },
      ],
    })
    await router.push('/setup')
    const wrapper = mount(SetupView, { global: { plugins: [router] } })

    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    await wrapper.find('input').setValue('https://172.21.0.1:9443/')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    const link = wrapper.get('.cert-help a')
    expect(link.attributes('href')).toBe('https://172.21.0.1:9443')
    expect(link.attributes('target')).toBe('_blank')
    expect(link.attributes('rel')).toBe('noopener noreferrer')

    await wrapper.find('input').setValue('http://172.21.0.1:9090')
    expect(wrapper.find('.cert-help').exists()).toBe(false)

    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(wrapper.find('.cert-help').exists()).toBe(false)

    mockFetch(() => ({ status: 401, body: {} }))
    await wrapper.find('input').setValue('https://172.21.0.1:9443')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(wrapper.find('.cert-help').exists()).toBe(false)
  })
})
