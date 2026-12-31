import { readFileSync } from 'node:fs'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { saveBackend } from '../src/api/backend'
import { api } from '../src/api/mihomo'
import { toasts } from '../src/composables/toast'
import ConnectionsView from '../src/views/ConnectionsView.vue'
import OverviewView from '../src/views/OverviewView.vue'
import ProxiesView from '../src/views/ProxiesView.vue'
import RulesView from '../src/views/RulesView.vue'
import { FakeSocket, installFakeSocket, mockFetch } from './helpers'

enableAutoUnmount(afterEach)

const proxies = {
  GLOBAL: { name: 'GLOBAL', type: 'Selector', now: 'Proxy', all: ['Auto', 'Proxy', 'DIRECT'], history: [] },
  Proxy: { name: 'Proxy', type: 'Selector', now: 'JP', all: ['JP', 'HK', 'Auto'], history: [] },
  Auto: { name: 'Auto', type: 'URLTest', now: 'HK', all: ['JP', 'HK'], history: [] },
  JP: { name: 'JP', type: 'Vmess', udp: true, history: [{ time: '', delay: 80 }] },
  HK: { name: 'HK', type: 'Trojan', history: [{ time: '', delay: 320 }] },
  DIRECT: { name: 'DIRECT', type: 'Direct', history: [] },
}

beforeEach(() => {
  toasts.splice(0)
  saveBackend({ url: 'http://127.0.0.1:9090', secret: '' })
  installFakeSocket()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('ProxiesView', () => {
  function controller(data = proxies) {
    return mockFetch((call) => {
      if (call.path === '/proxies') return { body: { proxies: structuredClone(data) } }
      if (call.path === '/configs') return { body: { mode: 'rule', 'log-level': 'info' } }
      if (call.path === '/providers/proxies') return { body: { providers: {} } }
      if (call.path === '/proxies/JP/delay') return { body: { delay: 120 } }
      if (call.path === '/proxies/HK/delay') return { body: { delay: 95 } }
      if (call.path === '/proxies/Auto/delay') return { status: 504, body: { message: 'Timeout' } }
      return undefined
    })
  }

  it('lists groups in config order and shows the current latency', async () => {
    controller()
    const wrapper = mount(ProxiesView)
    await flushPromises()
    const titles = wrapper.findAll('.group h2').map((h) => h.text())
    expect(titles).toEqual(['Auto', 'Proxy'])
    // Auto is opened first; its current member HK reports 320 ms.
    expect(wrapper.find('.group .now').text()).toContain('HK')
    expect(wrapper.find('.group .now').text()).toContain('320 ms')
  })

  it('switches a selector group with PUT /proxies/{group}', async () => {
    const calls = controller()
    const wrapper = mount(ProxiesView)
    await flushPromises()
    const proxyGroup = wrapper.findAll('.group')[1]
    expect(proxyGroup.get('.group-toggle').attributes('aria-expanded')).toBe('false')
    await proxyGroup.find('.group-toggle').trigger('click')
    expect(proxyGroup.get('.group-toggle').attributes('aria-expanded')).toBe('true')
    expect(proxyGroup.find('button button, button [role="button"]').exists()).toBe(false)
    const hk = proxyGroup.findAll('.node').find((n) => n.find('.node-name').text() === 'HK')!
    await hk.find('.node-name').trigger('click')
    await flushPromises()
    const put = calls.find((c) => c.method === 'PUT')!
    expect(put.path).toBe('/proxies/Proxy')
    expect(put.body).toEqual({ name: 'HK' })
    expect(proxyGroup.find('.node.current .node-name').text()).toBe('HK')
  })

  it('switches the proxy mode from the proxies page and shows GLOBAL in global mode', async () => {
    const calls = controller()
    const wrapper = mount(ProxiesView)
    await flushPromises()
    const global = wrapper.findAll('.segmented button').find((b) => b.text() === '全局')!
    await global.trigger('click')
    await flushPromises()
    const patch = calls.find((c) => c.method === 'PATCH')!
    expect(patch.path).toBe('/configs')
    expect(patch.body).toEqual({ mode: 'global' })
    expect(global.classes()).toContain('on')
    expect(wrapper.findAll('.group h2').map((h) => h.text())[0]).toBe('GLOBAL')
  })

  it('does not let users click members of an automatic group', async () => {
    const calls = controller()
    const wrapper = mount(ProxiesView)
    await flushPromises()
    const autoNodes = wrapper.findAll('.group')[0].findAll('.node')
    expect(autoNodes.every((n) => n.find('button.node-name').element.hasAttribute('disabled'))).toBe(true)
    await autoNodes[0].find('.node-name').trigger('click')
    await flushPromises()
    expect(calls.some((c) => c.method === 'PUT')).toBe(false)
  })

  it('tests a whole group and shows the new latencies', async () => {
    const calls = controller()
    const wrapper = mount(ProxiesView)
    await flushPromises()
    const proxyGroup = wrapper.findAll('.group')[1]
    await proxyGroup.find('.group-toggle').trigger('click')
    await proxyGroup.find('.now button').trigger('click')
    await flushPromises()
    const tested = calls.filter((c) => c.path.endsWith('/delay')).map((c) => c.path).sort()
    expect(tested).toEqual(['/proxies/Auto/delay', '/proxies/HK/delay', '/proxies/JP/delay'])
    expect(calls.find((c) => c.path === '/proxies/JP/delay')!.search.get('url')).toBe('https://www.gstatic.com/generate_204')
    expect(proxyGroup.text()).toContain('95 ms')
    expect(proxyGroup.text()).toContain('120 ms')
    // A node that times out says so instead of going back to 测速.
    const auto = proxyGroup.findAll('.node').find((n) => n.find('.node-name').text() === 'Auto')!
    expect(auto.find('.node-delay').text()).toBe('超时')
  })

  it('stops the group after losing the controller', async () => {
    const data = structuredClone(proxies)
    data.Auto.all = Array.from({ length: 20 }, (_, i) => String(i))
    const calls = controller(data)
    const wrapper = mount(ProxiesView)
    await flushPromises()
    const fetch = vi.fn().mockRejectedValue(new Error('offline'))
    vi.stubGlobal('fetch', fetch)
    await wrapper.get('.now button').trigger('click')
    await flushPromises()
    expect(fetch).toHaveBeenCalledTimes(8)
    expect(calls.filter((c) => c.path === '/proxies')).toHaveLength(1)
    expect(toasts.map((t) => t.text)).toEqual(['无法连接到 http://127.0.0.1:9090'])
  })

  it('aborts in-flight tests and never sends remaining nodes to another backend', async () => {
    const data = structuredClone(proxies)
    data.Auto.all = Array.from({ length: 20 }, (_, i) => String(i))
    controller(data)
    const wrapper = mount(ProxiesView)
    await flushPromises()
    const signals: AbortSignal[] = []
    vi.stubGlobal('fetch', (_url: string, { signal }: { signal: AbortSignal }) => {
      signals.push(signal)
      return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
    })
    await wrapper.get('.now button').trigger('click')
    saveBackend({ url: 'http://other', secret: '' })
    wrapper.unmount()
    await flushPromises()
    expect(signals).toHaveLength(8)
    expect(signals.every((s) => s.aborted)).toBe(true)
    expect(toasts).toHaveLength(0)
  })

  it('tests subscription nodes through their provider and explains failures', async () => {
    const withSub = structuredClone(proxies) as Record<string, any>
    withSub.Proxy.all = ['JP', 'SG', 'US']
    withSub.SG = { name: 'SG', type: 'Shadowsocks', history: [] }
    withSub.US = { name: 'US', type: 'Shadowsocks', history: [] }
    const calls = mockFetch((call) => {
      if (call.path === '/proxies') return { body: { proxies: withSub } }
      if (call.path === '/configs') return { body: { mode: 'rule' } }
      if (call.path === '/providers/proxies')
        return {
          body: {
            providers: {
              broken: { name: 'broken', type: 'Proxy', vehicleType: 'HTTP', proxies: null },
              sub: { name: 'sub', type: 'Proxy', vehicleType: 'HTTP', proxies: [withSub.SG, withSub.US] },
              default: { name: 'default', type: 'Proxy', vehicleType: 'Compatible', proxies: [withSub.JP] },
            },
          },
        }
      if (call.path === '/proxies/JP/delay') return { body: { delay: 120 } }
      if (call.path === '/providers/proxies/sub/SG/healthcheck') return { body: { delay: 88 } }
      if (call.path === '/providers/proxies/sub/US/healthcheck')
        return { status: 503, body: { message: 'An error occurred in the delay test' } }
      return { status: 404, body: { message: 'resource not found' } }
    })
    const wrapper = mount(ProxiesView)
    await flushPromises()
    const proxyGroup = wrapper.findAll('.group')[1]
    await proxyGroup.find('.group-toggle').trigger('click')
    await proxyGroup.find('.now button').trigger('click')
    await flushPromises()
    expect(wrapper.get('tbody tr td:nth-child(3)').text()).toBe('0')
    expect(calls.some((c) => c.path === '/proxies/SG/delay')).toBe(false)
    const node = (n: string) => proxyGroup.findAll('.node').find((x) => x.find('.node-name').text() === n)!
    expect(node('SG').find('.node-delay').text()).toBe('88 ms')
    expect(node('JP').find('.node-delay').text()).toBe('120 ms')
    expect(node('US').find('.node-delay').text()).toBe('失败')
    expect(node('US').find('.node-delay').attributes('title')).toBe('An error occurred in the delay test')
  })

  it('tests a single node inside an automatic group', async () => {
    const calls = controller()
    const wrapper = mount(ProxiesView)
    await flushPromises()
    const autoGroup = wrapper.findAll('.group')[0]
    const jp = autoGroup.findAll('.node').find((n) => n.find('.node-name').text() === 'JP')!
    await jp.find('.node-delay').trigger('click')
    await flushPromises()
    expect(calls.some((c) => c.path === '/proxies/JP/delay')).toBe(true)
    expect(jp.find('.node-delay').text()).toBe('120 ms')
  })
})

describe('ConnectionsView', () => {
  const connection = (download: number) => ({
    id: 'c1',
    metadata: {
      network: 'tcp',
      type: 'HTTP',
      sourceIP: '192.168.1.5',
      destinationIP: '1.2.3.4',
      destinationGeoIP: ['us'],
      sourcePort: '50000',
      destinationPort: '443',
      host: 'example.com',
      process: 'curl',
    },
    upload: 100,
    download,
    start: new Date(0).toISOString(),
    chains: ['JP', 'Proxy'],
    rule: 'DOMAIN-SUFFIX',
    rulePayload: 'example.com',
  })

  it('maps all connections from the existing overview stream and clears stale regions', async () => {
    const wrapper = mount(OverviewView)
    const socket = FakeSocket.last('/connections')
    const us = connection(0)
    const japan = { ...us, id: 'jp', metadata: { ...us.metadata, destinationGeoIP: ['private', 'jp'] } }
    const unknown = { ...us, id: 'unknown', metadata: { ...us.metadata, destinationGeoIP: null, destinationIP: '', remoteDestination: '8.8.8.8' } }
    socket.emit({ connections: [us, { ...us, id: 'other' }, japan, unknown] })
    await flushPromises()
    expect(FakeSocket.instances.filter((s) => new URL(s.url).pathname === '/connections')).toHaveLength(1)
    expect(wrapper.findAll('.route')).toHaveLength(2)
    expect(wrapper.get('.callout').text()).toBe('美国 · 2')
    expect(wrapper.get('.unknown').text()).toContain('1')
    await wrapper.findAll('.places button')[1].trigger('click')
    expect(wrapper.get('.callout').text()).toBe('日本 · 1')
    socket.emit({ connections: null })
    await flushPromises()
    expect(wrapper.find('.route').exists()).toBe(false)
    expect(wrapper.text()).toContain('暂无活动连接')
  })

  it('keeps the map in sync with device selection, search and pause', async () => {
    const wrapper = mount(ConnectionsView)
    const socket = FakeSocket.last('/connections')
    const us = connection(0)
    const japan = { ...us, id: 'jp', metadata: { ...us.metadata, sourceIP: '192.168.1.8', destinationIP: '9.8.7.6', destinationGeoIP: ['JP'] } }
    socket.emit({ connections: [us, japan] })
    await flushPromises()
    expect(wrapper.findAll('.route')).toHaveLength(2)
    await wrapper.get('.search').setValue('日本')
    expect(wrapper.get('.location').text()).toContain('日本 · 9.8.7.6')
    expect(wrapper.get('.callout').text()).toBe('日本 · 1')
    await wrapper.get('.search').setValue('1.2.3.4')
    expect(wrapper.get('.callout').text()).toBe('美国 · 1')
    await wrapper.get('.search').setValue('')
    await wrapper.get('.source-select').setValue('192.168.1.8')
    expect(wrapper.findAll('.route')).toHaveLength(1)
    await wrapper.get('.toolbar button').trigger('click')
    socket.emit({ connections: [us] })
    await flushPromises()
    expect(wrapper.get('.callout').text()).toBe('日本 · 1')
    await wrapper.get('.toolbar button').trigger('click')
    socket.emit({ connections: [us] })
    await flushPromises()
    expect(wrapper.find('.route').exists()).toBe(false)
  })

  it('loads one local database for missing IPv4 and IPv6 regions without sending IPs', async () => {
    const fetch = vi.fn(async () => new Response(readFileSync('src/assets/geoip.bin')))
    vi.stubGlobal('fetch', fetch)
    const wrapper = mount(ConnectionsView)
    const sample = connection(0)
    const ips = ['8.8.8.8', '2001:4860:4860::8888', '::ffff:8.8.8.8', '192.168.1.2', '198.18.0.1', '::1', 'invalid']
    const connections = ips.map((destinationIP) => ({
      ...sample, id: destinationIP, metadata: { ...sample.metadata, destinationIP, destinationGeoIP: null },
    }))
    FakeSocket.last('/connections').emit({ connections: [...connections, {
      ...sample, id: 'direct', chains: ['DIRECT'],
      metadata: { ...sample.metadata, destinationIP: '', remoteDestination: '8.8.8.8', destinationGeoIP: [] },
    }] })
    await vi.waitFor(() => expect(wrapper.get('.callout').text()).toBe('美国 · 4'))
    expect(wrapper.get('.unknown').text()).toContain('4')
    expect(fetch).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/\/geoip\.bin$/))
  })

  it('orders fractional and whole seconds chronologically', async () => {
    const wrapper = mount(ConnectionsView)
    const earlier = { ...connection(0), start: '2026-12-28T10:00:00+08:00' }
    const later = { ...connection(0), id: 'c2', start: '2026-12-28T10:00:00.5+08:00',
      metadata: { ...earlier.metadata, host: 'new.example' } }
    FakeSocket.last('/connections').emit({ connections: [earlier, later] })
    await flushPromises()
    expect(wrapper.get('tbody tr .host').text()).toBe('new.example:443')
  })

  it('limits device disconnects and counts failures without skipping later connections', async () => {
    vi.stubGlobal('confirm', () => true)
    let pending = 0
    let maximum = 0
    const close = vi.spyOn(api, 'closeConnection').mockImplementation(async (id) => {
      maximum = Math.max(maximum, ++pending)
      await Promise.resolve()
      pending--
      if (id === '5') throw new Error('failed')
    })
    const wrapper = mount(ConnectionsView)
    const connections = Array.from({ length: 17 }, (_, i) => ({ ...connection(0), id: String(i) }))
    FakeSocket.last('/connections').emit({ connections })
    await flushPromises()
    await wrapper.get('.source-select').setValue('192.168.1.5')
    await wrapper.get('.toolbar .danger').trigger('click')
    await flushPromises()
    expect(close).toHaveBeenCalledTimes(17)
    expect(maximum).toBe(8)
    expect(toasts[0].text).toContain('1 个断开失败')
  })

  it('renders live connections with per-second speed', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000)
    const wrapper = mount(ConnectionsView)
    await flushPromises()
    const socket = FakeSocket.last('/connections')
    expect(new URL(socket.url).searchParams.get('interval')).toBe('1000')

    socket.emit({ downloadTotal: 0, uploadTotal: 0, connections: [connection(1024)] })
    now.mockReturnValue(2000)
    socket.emit({ downloadTotal: 0, uploadTotal: 0, connections: [connection(1024 + 2048)] })
    await flushPromises()

    const row = wrapper.find('tbody tr')
    expect(row.text()).toContain('example.com:443')
    expect(row.text()).toContain('Proxy → JP')
    expect(row.text()).toContain('DOMAIN-SUFFIX(example.com)')
    expect(row.text()).toContain('2.0 KB/s')
  })

  it('closes one connection with DELETE /connections/{id}', async () => {
    const calls = mockFetch(() => undefined)
    const wrapper = mount(ConnectionsView)
    await flushPromises()
    FakeSocket.last('/connections').emit({ downloadTotal: 0, uploadTotal: 0, connections: [connection(10)] })
    await flushPromises()
    await wrapper.find('tbody button.danger').trigger('click')
    await flushPromises()
    expect(calls[0]).toMatchObject({ method: 'DELETE', path: '/connections/c1' })
  })
  it('filters by source device and closes only that device', async () => {
    const calls = mockFetch(() => undefined)
    vi.stubGlobal('confirm', () => true)
    const wrapper = mount(ConnectionsView)
    await flushPromises()
    const other = { ...connection(10), id: 'c2', metadata: { ...connection(10).metadata, sourceIP: '192.168.1.9', host: 'other.com' } }
    FakeSocket.last('/connections').emit({ downloadTotal: 0, uploadTotal: 0, connections: [connection(10), other] })
    await flushPromises()

    const options = wrapper.findAll('select[title="按来源设备筛选"] option').map((o) => o.text())
    expect(options).toEqual(['全部设备', '192.168.1.5（1）', '192.168.1.9（1）'])

    await wrapper.find('select[title="按来源设备筛选"]').setValue('192.168.1.9')
    expect(wrapper.findAll('tbody tr')).toHaveLength(1)
    expect(wrapper.find('tbody tr').text()).toContain('other.com')

    await wrapper.findAll('.toolbar button').find((b) => b.text() === '断开该设备')!.trigger('click')
    await flushPromises()
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({ method: 'DELETE', path: '/connections/c2' })
  })

  it('keeps the device list still while the dropdown is open', async () => {
    mockFetch(() => undefined)
    const wrapper = mount(ConnectionsView)
    await flushPromises()
    const socket = FakeSocket.last('/connections')
    const other = { ...connection(10), id: 'c2', metadata: { ...connection(10).metadata, sourceIP: '192.168.1.9' } }
    socket.emit({ downloadTotal: 0, uploadTotal: 0, connections: [connection(10)] })
    await flushPromises()
    const select = wrapper.find('select[title="按来源设备筛选"]')
    const options = () => wrapper.findAll('select[title="按来源设备筛选"] option').map((o) => o.text())

    await select.trigger('focus')
    socket.emit({ downloadTotal: 0, uploadTotal: 0, connections: [connection(10), other] })
    await flushPromises()
    expect(options()).toEqual(['全部设备', '192.168.1.5（1）'])

    await select.trigger('blur')
    expect(options()).toEqual(['全部设备', '192.168.1.5（1）', '192.168.1.9（1）'])
  })

  it('clicking a source IP filters to that device', async () => {
    mockFetch(() => undefined)
    const wrapper = mount(ConnectionsView)
    await flushPromises()
    const other = { ...connection(10), id: 'c2', metadata: { ...connection(10).metadata, sourceIP: '192.168.1.9' } }
    FakeSocket.last('/connections').emit({ downloadTotal: 0, uploadTotal: 0, connections: [connection(10), other] })
    await flushPromises()
    await wrapper.find('tbody button.link').trigger('click')
    expect(wrapper.findAll('tbody tr')).toHaveLength(1)
  })
})

describe('RulesView', () => {
  const local = { name: 'local', vehicleType: 'File' }

  it('pages rules, searches without losing the original index and hides update-all for local sources', async () => {
    const rules = Array.from({ length: 502 }, (_, i) => ({ type: 'DOMAIN', payload: 'host' + i, proxy: 'Proxy' }))
    mockFetch(({ path }) => ({ body: path === '/rules' ? { rules } : { providers: { local } } }))
    const wrapper = mount(RulesView)
    await flushPromises()
    expect(wrapper.find('.section-header button').exists()).toBe(false)
    expect(wrapper.findAll('.stack-table tbody tr')).toHaveLength(500)
    await wrapper.get('.more button').trigger('click')
    expect(wrapper.findAll('.stack-table tbody tr')).toHaveLength(502)
    await wrapper.get('.search').setValue('HOST501')
    expect(wrapper.findAll('.stack-table tbody tr')).toHaveLength(1)
    expect(wrapper.get('.stack-table tbody td').text()).toBe('502')
    await wrapper.get('.search').setValue('')
    expect(wrapper.findAll('.stack-table tbody tr')).toHaveLength(500)
  })

  it('updates only remote sets once, reports partial failure and reloads once', async () => {
    const providers = { local, a: { name: 'a', vehicleType: 'HTTP' }, b: { name: 'b', vehicleType: 'HTTP' } }
    const calls = mockFetch(({ method, path }) => {
      if (method === 'PUT') return { status: path.endsWith('/a') ? 500 : 204 }
      return { body: path === '/rules' ? { rules: [] } : { providers } }
    })
    const wrapper = mount(RulesView)
    await flushPromises()
    const update = wrapper.get('.section-header button')
    await update.trigger('click')
    expect(update.element.hasAttribute('disabled')).toBe(true)
    await update.trigger('click')
    await flushPromises()
    expect(calls.filter((c) => c.method === 'PUT').map((c) => c.path)).toEqual(['/providers/rules/a', '/providers/rules/b'])
    expect(calls.filter((c) => c.path === '/rules')).toHaveLength(2)
    expect(toasts).toHaveLength(1)
    expect(toasts[0].text).toContain('已更新 1 个规则集，失败：a')
    expect(update.element.hasAttribute('disabled')).toBe(false)
  })
})
