import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { defineComponent, h } from 'vue'
import { version as packageVersion } from '../package.json'
import App from '../src/App.vue'
import { activeBackend, backends, removeBackend, saveBackend, selectBackend } from '../src/api/backend'
import { stopLogs } from '../src/composables/logs'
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
