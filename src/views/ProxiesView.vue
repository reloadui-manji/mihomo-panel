<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { api, type Mode, type Proxy, type ProxyProvider } from '../api/mihomo'
import ProxyGroupCard from '../components/ProxyGroupCard.vue'
import { settings } from '../composables/settings'
import { useBackendTask } from '../composables/useBackendTask'
import { attempt, toast } from '../composables/toast'
import { ApiError } from '../api/client'
import { DELAY_FAILED, DELAY_TIMEOUT, formatBytes, lastDelay } from '../format'

const task = useBackendTask()
const proxies = ref<Record<string, Proxy>>({})
const providers = ref<ProxyProvider[]>([])
/**
 * Node name → the provider it comes from. mihomo's /proxies/{name}/delay only
 * knows nodes written in the config file; subscription nodes have to be tested
 * through their provider.
 */
const providerOf = ref(new Map<string, string>())
/** Why a node's last test failed, shown when hovering its result. */
const failures = reactive<Record<string, string>>({})
const mode = ref<Mode>('rule')
const loading = ref(false)
const sortByDelay = ref(false)

/** Latencies measured in this page, newer than what /proxies reported. */
const measured = reactive<Record<string, number>>({})
const openGroups = reactive(new Set<string>())
const testingGroups = reactive(new Set<string>())
const testingNodes = reactive(new Set<string>())
const busyProviders = reactive(new Set<string>())

const GROUP_TYPES = new Set(['Selector', 'URLTest', 'Fallback', 'LoadBalance', 'Relay'])

const groups = computed(() => {
  const all = proxies.value
  // GLOBAL.all lists groups in config order; fall back to object order.
  const order = all.GLOBAL?.all ?? Object.keys(all)
  const list = order
    .map((name) => all[name])
    .filter((p): p is Proxy => !!p && GROUP_TYPES.has(p.type) && p.name !== 'GLOBAL')
    .filter((p) => !(settings.hideHiddenGroups && p.hidden))
  if (mode.value === 'global' && all.GLOBAL) list.unshift(all.GLOBAL)
  return list
})

function delayOf(name: string, depth = 0): number {
  if (name in measured) return measured[name]
  const proxy = proxies.value[name]
  if (!proxy) return 0
  // A group's latency is that of its current member (depth guards odd configs).
  if (proxy.all && proxy.now && proxy.now !== name && depth < 8) return delayOf(proxy.now, depth + 1)
  return lastDelay(proxy.history)
}

async function load() {
  loading.value = true
  try {
    const [p, c, prov] = await Promise.all([api.proxies(), api.configs(), api.proxyProviders()])
    proxies.value = p.proxies
    mode.value = c.mode
    const owners = new Map<string, string>()
    for (const provider of Object.values(prov.providers)) {
      if (provider.vehicleType === 'Compatible') continue
      for (const node of provider.proxies ?? []) owners.set(node.name, provider.name)
    }
    providerOf.value = owners
    providers.value = Object.values(prov.providers)
      .filter((x) => x.vehicleType !== 'Compatible')
      .sort((a, b) => a.name.localeCompare(b.name))
    for (const key of Object.keys(measured)) delete measured[key]
    for (const key of Object.keys(failures)) delete failures[key]
    if (openGroups.size === 0 && groups.value[0]) openGroups.add(groups.value[0].name)
  } catch (error) {
    if (task.current()) toast(error instanceof Error ? error.message : String(error), 'error')
  } finally {
    loading.value = false
  }
}

onMounted(load)

function toggle(name: string) {
  if (openGroups.has(name)) openGroups.delete(name)
  else openGroups.add(name)
}

async function select(group: Proxy, name: string) {
  if (group.type !== 'Selector' || group.now === name) return
  const ok = await attempt(() => api.selectProxy(group.name, name))
  if (ok) group.now = name
}

/** How many single-node tests run at once when testing a group. */
const CONCURRENCY = 8

/**
 * Test every member one by one (a few at a time) so results show up as they
 * arrive. mihomo's group test only answers when the slowest node is done,
 * which with a big subscription looks like nothing is happening.
 */
async function testGroup(group: Proxy) {
  if (testingGroups.has(group.name)) return
  testingGroups.add(group.name)
  const names = [...new Set(group.all ?? [])]
  let next = 0
  let reached = 0
  let unreachable = ''
  const worker = async () => {
    while (next < names.length && !unreachable && task.current()) {
      const result = await testNode(names[next++])
      if (result === true) reached++
      else if (result) unreachable = result
    }
  }
  try {
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, names.length) }, worker))
    if (!task.current()) return
    if (unreachable) return toast(unreachable, 'error')
    if (names.length && !reached) {
      const allTimedOut = names.every((n) => measured[n] === DELAY_TIMEOUT)
      toast(
        allTimedOut
          ? `${group.name} 的节点全部超时，可以在配置页换个测速地址或调大超时`
          : `${group.name} 的节点都没测通，鼠标停在“失败”上可以看到 mihomo 给的原因`,
        'error',
      )
    }
    // Automatic groups pick a node from the new results; show their choice.
    if (group.type !== 'Selector') await refreshProxies()
  } finally {
    testingGroups.delete(group.name)
  }
}

/** Reload proxy state without dropping latencies measured on this page. */
async function refreshProxies() {
  try {
    proxies.value = (await api.proxies()).proxies
  } catch {
    // Keep what is shown; the next full refresh will retry.
  }
}

/**
 * Test one node. Returns true when it answered, an error message when the
 * controller itself can't be reached, and false when the node failed.
 */
async function testNode(name: string): Promise<boolean | string> {
  if (testingNodes.has(name)) return false
  testingNodes.add(name)
  delete failures[name]
  const provider = providerOf.value.get(name)
  try {
    const { delay } = provider
      ? await api.providerProxyDelay(provider, name, settings.testUrl, settings.testTimeout, task)
      : await api.proxyDelay(name, settings.testUrl, settings.testTimeout, task)
    if (delay > 0) {
      measured[name] = delay
      return true
    }
    measured[name] = DELAY_FAILED
    failures[name] = 'mihomo 没有返回延迟'
    return false
  } catch (error) {
    if (error instanceof ApiError && error.status === 0) {
      measured[name] = DELAY_FAILED
      failures[name] = error.message
      return error.message
    }
    const timedOut = error instanceof ApiError && error.status === 504
    measured[name] = timedOut ? DELAY_TIMEOUT : DELAY_FAILED
    failures[name] = timedOut
      ? `${settings.testTimeout} 毫秒内没有测通`
      : error instanceof Error
        ? error.message
        : String(error)
    return false
  } finally {
    testingNodes.delete(name)
  }
}

const modes: { value: Mode; label: string }[] = [
  { value: 'rule', label: '规则' },
  { value: 'global', label: '全局' },
  { value: 'direct', label: '直连' },
]

async function setMode(value: Mode) {
  if (mode.value === value) return
  const label = modes.find((m) => m.value === value)?.label
  const ok = await attempt(() => api.patchConfigs({ mode: value }), `已切换为${label}模式`)
  if (ok) mode.value = value
}

async function providerAction(provider: ProxyProvider, kind: 'update' | 'check') {
  busyProviders.add(provider.name)
  const ok = await attempt(
    () => (kind === 'update' ? api.updateProxyProvider(provider.name) : api.healthcheckProxyProvider(provider.name)),
    kind === 'update' ? `${provider.name} 已更新` : `${provider.name} 健康检查完成`,
  )
  busyProviders.delete(provider.name)
  if (ok && task.current()) await load()
}

function usage(p: ProxyProvider): string {
  const info = p.subscriptionInfo
  if (!info?.Total) return ''
  const used = (info.Upload ?? 0) + (info.Download ?? 0)
  const expire = info.Expire ? `，到期 ${new Date(info.Expire * 1000).toLocaleDateString()}` : ''
  return `已用 ${formatBytes(used)} / ${formatBytes(info.Total)}${expire}`
}
</script>

<template>
  <div class="page">
    <div class="page-header">
      <h1>代理</h1>
      <div class="toolbar">
        <div class="segmented" title="代理模式">
          <button v-for="m in modes" :key="m.value" :class="{ on: mode === m.value }" @click="setMode(m.value)">
            {{ m.label }}
          </button>
        </div>
        <label class="muted check"><input v-model="sortByDelay" type="checkbox" /> 按延迟排序</label>
        <button :disabled="loading" @click="load">{{ loading ? '刷新中…' : '刷新' }}</button>
      </div>
    </div>

    <p v-if="!loading && !groups.length" class="card empty">没有找到代理组</p>

    <div class="groups">
      <ProxyGroupCard
        v-for="group in groups"
        :key="group.name"
        :group="group"
        :proxies="proxies"
        :delay-of="delayOf"
        :sort-by-delay="sortByDelay"
        :open="openGroups.has(group.name)"
        :testing="testingGroups.has(group.name)"
        :testing-nodes="testingNodes"
        :failures="failures"
        @toggle="toggle(group.name)"
        @test="testGroup(group)"
        @test-node="testNode"
        @select="select(group, $event)"
      />
    </div>

    <section v-if="providers.length" class="card">
      <h2>代理集合（proxy-providers）</h2>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>名称</th>
              <th>类型</th>
              <th>节点数</th>
              <th>订阅</th>
              <th>更新时间</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="p in providers" :key="p.name">
              <td>{{ p.name }}</td>
              <td><span class="badge">{{ p.vehicleType }}</span></td>
              <td>{{ p.proxies?.length ?? 0 }}</td>
              <td class="muted">{{ usage(p) }}</td>
              <td class="muted">{{ p.updatedAt ? new Date(p.updatedAt).toLocaleString() : '' }}</td>
              <td class="actions">
                <button class="small" :disabled="busyProviders.has(p.name)" @click="providerAction(p, 'check')">健康检查</button>
                <button class="small" :disabled="busyProviders.has(p.name)" @click="providerAction(p, 'update')">更新</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>

<style scoped>
/* Group cards: one column on narrow screens, two or three as the window widens. */
.groups {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
  align-items: start;
}

@media (min-width: 960px) {
  .groups {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (min-width: 1500px) {
  .groups {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

.check {
  display: flex;
  align-items: center;
  gap: 4px;
}

.actions {
  display: flex;
  gap: 6px;
  justify-content: flex-end;
}
</style>
