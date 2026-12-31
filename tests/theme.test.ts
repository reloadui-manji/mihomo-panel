import { readFileSync } from 'node:fs'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { defineComponent, h } from 'vue'
import App from '../src/App.vue'
import { saveBackend } from '../src/api/backend'
import ConnectionMap from '../src/components/ConnectionMap.vue'
import { stopLogs } from '../src/composables/logs'
import { resetSettings, settings } from '../src/composables/settings'
import { applyTheme, normalizeTheme, THEMES } from '../src/themes'
import ConfigView from '../src/views/ConfigView.vue'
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
  resetSettings()
  saveBackend({ url: 'http://127.0.0.1:9090', secret: '' })
  installFakeSocket()
})

afterEach(() => {
  resetSettings()
  stopLogs()
  vi.unstubAllGlobals()
})

describe('themes', () => {
  it('normalizes valid and invalid theme values', () => {
    for (const t of THEMES) expect(normalizeTheme(t.id)).toBe(t.id)
    expect(normalizeTheme('unknown')).toBe('system')
    expect(normalizeTheme(null)).toBe('system')
    expect(normalizeTheme(123)).toBe('system')
  })

  it('defines matching CSS rules for every themed palette', () => {
    const css = readFileSync('src/style.css', 'utf8')
    for (const t of THEMES) {
      if (t.id === 'system' || t.id === 'light') continue
      expect(css).toContain(`:root[data-theme='${t.id}']`)
    }
  })

  it('applies data-theme on the document root and resets cleanly', () => {
    applyTheme('nord')
    expect(document.documentElement.dataset.theme).toBe('nord')
    applyTheme('system')
    expect(document.documentElement.dataset.theme).toBeUndefined()

    settings.theme = 'amber'
    expect(document.documentElement.dataset.theme).toBe('amber')
    resetSettings()
    expect(settings.theme).toBe('system')
    expect(document.documentElement.dataset.theme).toBeUndefined()
  })

  it('lets users switch themes in ConfigView and reset to system', async () => {
    mockFetch(({ path }) => (path === '/configs' ? { body: { mode: 'rule', 'log-level': 'info' } } : undefined))
    const wrapper = mount(ConfigView)
    await flushPromises()

    const celadon = wrapper.findAll('.theme-card').find((b) => b.text().includes('霜青'))!
    await celadon.trigger('click')
    expect(settings.theme).toBe('celadon')
    expect(document.documentElement.dataset.theme).toBe('celadon')
    expect(celadon.attributes('aria-pressed')).toBe('true')

    const resetBtn = wrapper.findAll('button').find((b) => b.text() === '恢复默认')!
    await resetBtn.trigger('click')
    expect(settings.theme).toBe('system')
    expect(document.documentElement.dataset.theme).toBeUndefined()
  })

  it('switches themes from the sidebar popover and closes on Escape', async () => {
    mockFetch(() => ({ body: { version: 'v1' } }))
    const router = makeRouter()
    await router.push('/')
    const wrapper = mount(App, { global: { plugins: [router] }, attachTo: document.body })
    await flushPromises()

    const trigger = wrapper.get('.theme-trigger')
    expect(trigger.text()).toContain('跟随系统')
    await trigger.trigger('click')
    expect(wrapper.find('.theme-popover').exists()).toBe(true)

    const forest = wrapper.findAll('.theme-popover .theme-card').find((b) => b.text().includes('深林'))!
    await forest.trigger('click')
    expect(settings.theme).toBe('forest')
    expect(document.documentElement.dataset.theme).toBe('forest')
    expect(wrapper.find('.theme-popover').exists()).toBe(false)
    expect(trigger.text()).toContain('深林')

    await trigger.trigger('click')
    expect(wrapper.find('.theme-popover').exists()).toBe(true)
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await flushPromises()
    expect(wrapper.find('.theme-popover').exists()).toBe(false)
  })

  it('renders inline themeable basemap paths in ConnectionMap', () => {
    const wrapper = mount(ConnectionMap, { props: { connections: [] } })
    expect(wrapper.get('.map-grid').attributes('d')).toBeTruthy()
    expect(wrapper.get('.map-land').attributes('d')).toBeTruthy()
  })
})
