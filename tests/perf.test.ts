import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { saveBackend } from '../src/api/backend'
import { stopLogs } from '../src/composables/logs'
import ConnectionsView from '../src/views/ConnectionsView.vue'
import LogsView from '../src/views/LogsView.vue'
import { FakeSocket, installFakeSocket, mockFetch } from './helpers'

function setHidden(hidden: boolean) {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
  document.dispatchEvent(new Event('visibilitychange'))
}

function connection(i: number) {
  return {
    id: `c${i}`,
    metadata: {
      network: 'tcp', type: 'HTTP', sourceIP: '192.168.1.5', destinationIP: '1.2.3.4',
      destinationGeoIP: ['us'],
      sourcePort: '1', destinationPort: '443', host: `h${i}.com`,
    },
    upload: 0, download: 0, start: new Date(i * 1000).toISOString(),
    chains: ['DIRECT'], rule: 'MATCH', rulePayload: '',
  }
}

beforeEach(() => {
  saveBackend({ url: 'http://127.0.0.1:9090', secret: '' })
  installFakeSocket()
  mockFetch(() => undefined)
})

afterEach(() => {
  stopLogs()
  setHidden(false)
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('performance', () => {
  it('closes streams while the tab is hidden and reopens when visible', async () => {
    mount(ConnectionsView)
    await flushPromises()
    const first = FakeSocket.last('/connections')
    setHidden(true)
    expect(first.closed).toBe(true)
    const count = FakeSocket.instances.length
    setHidden(false)
    expect(FakeSocket.instances.length).toBe(count + 1)
  })

  it('renders at most 200 connections until asked for more', async () => {
    const wrapper = mount(ConnectionsView)
    await flushPromises()
    const list = Array.from({ length: 450 }, (_, i) => connection(i))
    FakeSocket.last('/connections').emit({ downloadTotal: 0, uploadTotal: 0, connections: list })
    await flushPromises()
    expect(wrapper.findAll('tbody tr')).toHaveLength(200)
    expect(wrapper.get('.callout').text()).toBe('美国 · 450')
    expect(wrapper.findAll('.route')).toHaveLength(1)
    await wrapper.find('.more button').trigger('click')
    expect(wrapper.findAll('tbody tr')).toHaveLength(400)
  })

  it('batches log lines instead of re-rendering per line', async () => {
    vi.useFakeTimers()
    const wrapper = mount(LogsView)
    await flushPromises()
    const socket = FakeSocket.last('/logs')
    for (let i = 0; i < 50; i++) socket.emit({ type: 'info', payload: `line ${i}` })
    await flushPromises()
    expect(wrapper.findAll('.log li')).toHaveLength(0)
    vi.advanceTimersByTime(600)
    await flushPromises()
    const items = wrapper.findAll('.log li')
    expect(items).toHaveLength(50)
    expect(items[0].text()).toContain('line 49')
  })

  it('keeps a log flood cheap: renders one page and keeps only the newest lines', async () => {
    vi.useFakeTimers()
    const wrapper = mount(LogsView)
    await flushPromises()
    const socket = FakeSocket.last('/logs')
    for (let i = 0; i < 5000; i++) socket.emit({ type: 'debug', payload: `line ${i}` })
    vi.advanceTimersByTime(600)
    await flushPromises()
    const items = wrapper.findAll('.log li')
    expect(items).toHaveLength(100)
    expect(items[0].text()).toContain('line 4999')
    expect(wrapper.find('.more').text()).toContain('共 1000 条')
  })

  it('keeps collecting logs while the page is closed', async () => {
    vi.useFakeTimers()
    const first = mount(LogsView)
    await flushPromises()
    first.unmount()
    const socket = FakeSocket.last('/logs')
    expect(socket.closed).toBe(false)
    socket.emit({ type: 'info', payload: 'while away' })
    vi.advanceTimersByTime(600)
    const again = mount(LogsView)
    await flushPromises()
    expect(FakeSocket.instances.filter((s) => new URL(s.url).pathname === '/logs')).toHaveLength(1)
    expect(again.text()).toContain('while away')
  })
})
