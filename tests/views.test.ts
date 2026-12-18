import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { saveBackend } from '../src/api/backend'
import ConnectionsView from '../src/views/ConnectionsView.vue'
import ProxiesView from '../src/views/ProxiesView.vue'
import { FakeSocket, installFakeSocket, mockFetch } from './helpers'

const proxies = {
  GLOBAL: { name: 'GLOBAL', type: 'Selector', now: 'Proxy', all: ['Auto', 'Proxy', 'DIRECT'], history: [] },
  Proxy: { name: 'Proxy', type: 'Selector', now: 'JP', all: ['JP', 'HK', 'Auto'], history: [] },
  Auto: { name: 'Auto', type: 'URLTest', now: 'HK', all: ['JP', 'HK'], history: [] },
  JP: { name: 'JP', type: 'Vmess', udp: true, history: [{ time: '', delay: 80 }] },
  HK: { name: 'HK', type: 'Trojan', history: [{ time: '', delay: 320 }] },
  DIRECT: { name: 'DIRECT', type: 'Direct', history: [] },
}

beforeEach(() => {
  saveBackend({ url: 'http://127.0.0.1:9090', secret: '' })
  installFakeSocket()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('ProxiesView', () => {
  function controller() {
    return mockFetch((call) => {
      if (call.path === '/proxies') return { body: { proxies: structuredClone(proxies) } }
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
    await proxyGroup.find('.group-header').trigger('click')
    const hk = proxyGroup.findAll('.node').find((n) => n.find('.node-name').text() === 'HK')!
    await hk.trigger('click')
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
    expect(autoNodes.every((n) => n.attributes('aria-disabled') === 'true')).toBe(true)
    await autoNodes[0].trigger('click')
    await flushPromises()
    expect(calls.some((c) => c.method === 'PUT')).toBe(false)
  })

  it('tests a whole group and shows the new latencies', async () => {
    const calls = controller()
    const wrapper = mount(ProxiesView)
    await flushPromises()
    const proxyGroup = wrapper.findAll('.group')[1]
    await proxyGroup.find('.group-header').trigger('click')
    await proxyGroup.find('.group-header button').trigger('click')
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
    await proxyGroup.find('.group-header').trigger('click')
    await proxyGroup.find('.group-header button').trigger('click')
    await flushPromises()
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
