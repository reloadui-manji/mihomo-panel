import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { defineComponent, h } from 'vue'
import App from '../src/App.vue'
import { activeBackend, saveBackend, selectBackend } from '../src/api/backend'
import { stopLogs } from '../src/composables/logs'
import { installFakeSocket, mockFetch } from './helpers'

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
  installFakeSocket()
  saveBackend({ url: 'http://10.0.0.1:9090', secret: '' })
  saveBackend({ url: 'http://10.0.0.2:9090', secret: '' })
  selectBackend(0)
})

afterEach(() => {
  stopLogs()
  vi.unstubAllGlobals()
})

describe('sidebar backend switcher', () => {
  it('lists saved backends and switches with one click', async () => {
    mockFetch((call) => (call.path === '/version' ? { body: { version: 'v1.19.0' } } : undefined))
    const router = makeRouter()
    await router.push('/')
    const wrapper = mount(App, { global: { plugins: [router] } })
    await flushPromises()

    const buttons = wrapper.findAll('.backends button.backend')
    expect(buttons.map((b) => b.find('.backend-text span').text())).toEqual(['10.0.0.1:9090', '10.0.0.2:9090'])
    expect(buttons[0].classes()).toContain('active')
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
