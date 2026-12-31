<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { api, type Connection, type ConnectionsSnapshot } from '../api/mihomo'
import ConnectionMap from '../components/ConnectionMap.vue'
import { useStream } from '../composables/useStream'
import { attempt, toast } from '../composables/toast'
import { useBackendTask } from '../composables/useBackendTask'
import { formatBytes, formatDuration, formatSpeed } from '../format'
import { destinationIP, destinationRegion } from '../geoip'

interface Row extends Connection {
  startMs: number
  upSpeed: number
  downSpeed: number
}

type SortKey = 'start' | 'downSpeed' | 'upSpeed' | 'total'

const task = useBackendTask()
const rows = shallowRef<Row[]>([])
const closing = ref(false)
const paused = ref(false)
const search = ref('')
const sortKey = ref<SortKey>('start')
/** Source device (client IP) to show; empty shows every device. */
const source = ref('')
/** Re-rendering thousands of live rows every second is slow, so cap them. */
const PAGE = 200
const limit = ref(PAGE)
const now = ref(Date.now())

let previous = new Map<string, Row>()
let previousAt = 0

const { status } = useStream<ConnectionsSnapshot>(
  '/connections',
  (snap) => {
    const at = Date.now()
    const seconds = previousAt ? Math.max(0.5, (at - previousAt) / 1000) : 1
    const next = new Map<string, Row>()
    const list: Row[] = []
    for (const c of snap.connections ?? []) {
      const before = previous.get(c.id)
      const row = {
        ...c,
        startMs: before?.start === c.start ? before.startMs : Date.parse(c.start),
        upSpeed: before ? Math.max(0, (c.upload - before.upload) / seconds) : 0,
        downSpeed: before ? Math.max(0, (c.download - before.download) / seconds) : 0,
      }
      list.push(row)
      next.set(c.id, row)
    }
    previous = next
    previousAt = at
    if (!paused.value) {
      rows.value = list
      now.value = at
    }
  },
  ref({ interval: 1000 }),
)

function host(c: Connection): string {
  const m = c.metadata
  const name = m.host || m.sniffHost || destinationIP(c)
  return `${name.includes(':') ? `[${name}]` : name}:${m.destinationPort}`
}

function chain(c: Connection): string {
  return [...c.chains].reverse().join(' → ')
}

function rule(c: Connection): string {
  return c.rulePayload ? `${c.rule}(${c.rulePayload})` : c.rule
}

/** Devices that have connections now, in IP order; keeps the chosen one listed. */
const liveSources = computed(() => {
  const counts = new Map<string, number>()
  for (const c of rows.value) {
    const ip = c.metadata.sourceIP
    if (ip) counts.set(ip, (counts.get(ip) ?? 0) + 1)
  }
  if (source.value && !counts.has(source.value)) counts.set(source.value, 0)
  return [...counts.entries()]
    .map(([ip, count]) => ({ ip, count }))
    .sort((a, b) => a.ip.localeCompare(b.ip, undefined, { numeric: true }))
})

/**
 * The live list changes every second; while the dropdown is open, show a
 * frozen copy so the options don't move under the pointer.
 */
const frozenSources = shallowRef<{ ip: string; count: number }[] | null>(null)
const sources = computed(() => frozenSources.value ?? liveSources.value)
function freezeSources() {
  frozenSources.value = liveSources.value
}
function releaseSources() {
  frozenSources.value = null
}

const fromSource = computed(() =>
  source.value ? rows.value.filter((c) => c.metadata.sourceIP === source.value) : rows.value,
)

watch([search, source, sortKey], () => (limit.value = PAGE))

const visible = computed(() => {
  const q = search.value.trim().toLowerCase()
  const filtered = q
    ? fromSource.value.filter((c) =>
        [
          host(c), destinationIP(c), destinationRegion(c)?.name ?? '',
          chain(c), rule(c), c.metadata.process ?? '', c.metadata.sourceIP,
        ].some((s) => s.toLowerCase().includes(q)),
      )
    : fromSource.value
  const sorted = [...filtered]
  switch (sortKey.value) {
    case 'downSpeed':
      sorted.sort((a, b) => b.downSpeed - a.downSpeed)
      break
    case 'upSpeed':
      sorted.sort((a, b) => b.upSpeed - a.upSpeed)
      break
    case 'total':
      sorted.sort((a, b) => b.download + b.upload - (a.download + a.upload))
      break
    default:
      sorted.sort((a, b) => b.startMs - a.startMs)
  }
  return sorted
})

const shown = computed(() => visible.value.slice(0, limit.value).map((c) => {
  const ip = c.metadata.host || c.metadata.sniffHost ? destinationIP(c) : ''
  const location = [destinationRegion(c)?.name, ip].filter(Boolean).join(' · ')
  return { ...c, location }
}))

async function closeOne(id: string) {
  await attempt(() => api.closeConnection(id))
}

async function closeAll() {
  if (closing.value) return
  const ip = source.value
  if (ip) {
    const ids = fromSource.value.map((c) => c.id)
    if (!confirm(`断开 ${ip} 的 ${ids.length} 个连接？`)) return
    closing.value = true
    let failed = 0
    const batch = 8
    for (let i = 0; i < ids.length && task.current(); i += batch) {
      const results = await Promise.allSettled(ids.slice(i, i + batch).map((id) => api.closeConnection(id)))
      failed += results.filter((r) => r.status === 'rejected').length
    }
    closing.value = false
    if (!task.current()) return
    if (failed) toast(`${ip} 的 ${ids.length} 个连接中有 ${failed} 个断开失败`, 'error')
    else toast(`已断开 ${ip} 的连接`)
    return
  }
  if (!confirm(`断开全部 ${rows.value.length} 个连接？`)) return
  closing.value = true
  await attempt(() => api.closeAllConnections(), '已断开全部连接')
  closing.value = false
}
</script>

<template>
  <div class="page">
    <div class="page-header">
      <h1>
        连接
        <span class="muted count">{{ source ? `${fromSource.length} / ${rows.length}` : rows.length }}</span>
      </h1>
      <div class="toolbar">
        <select
          v-model="source"
          class="source-select"
          title="按来源设备筛选"
          @focus="freezeSources"
          @mousedown="freezeSources"
          @blur="releaseSources"
          @change="releaseSources"
        >
          <option value="">全部设备</option>
          <option v-for="s in sources" :key="s.ip" :value="s.ip">{{ s.ip }}（{{ s.count }}）</option>
        </select>
        <input v-model="search" placeholder="搜索主机、IP、地区等" aria-label="搜索主机、IP、地区、规则、链路或进程" class="search" />
        <select v-model="sortKey">
          <option value="start">最新</option>
          <option value="downSpeed">下载速度</option>
          <option value="upSpeed">上传速度</option>
          <option value="total">总流量</option>
        </select>
        <button @click="paused = !paused">{{ paused ? '继续' : '暂停' }}</button>
        <button class="danger" :disabled="closing || !fromSource.length" @click="closeAll">
          {{ source ? '断开该设备' : '全部断开' }}
        </button>
      </div>
    </div>

    <ConnectionMap v-show="visible.length" :connections="visible" />

    <div class="card table-card">
      <p v-if="status === 'certificate'" class="empty">请到「添加 / 管理」核对证书指纹</p>
      <p v-else-if="status !== 'open' && !rows.length" class="empty">正在连接…</p>
      <p v-else-if="!visible.length" class="empty">没有连接</p>
      <div v-else class="table-wrap">
        <table class="stack-table conn-table">
          <thead>
            <tr>
              <th class="w-host">主机</th>
              <th class="col-wide w-type">类型</th>
              <th class="w-rule">规则</th>
              <th class="w-chain">链路</th>
              <th class="w-num">↓ 速度</th>
              <th class="w-num">↑ 速度</th>
              <th class="col-wide w-num">↓ 流量</th>
              <th class="col-wide w-num">↑ 流量</th>
              <th class="col-wide w-time">时长</th>
              <th class="w-source">来源</th>
              <th class="w-action"></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="c in shown" :key="c.id">
              <td class="stack-title" :title="[host(c), c.location].filter(Boolean).join(' · ')">
                <span class="host">{{ host(c) }}</span>
                <span v-if="c.location" class="location">{{ c.location }}</span>
              </td>
              <td class="col-wide" data-label="类型"><span class="badge">{{ c.metadata.network }}</span> <span class="muted">{{ c.metadata.type }}</span></td>
              <td data-label="规则" :title="rule(c)">{{ rule(c) }}</td>
              <td data-label="链路" :title="chain(c)">{{ chain(c) }}</td>
              <td data-label="↓ 速度">{{ formatSpeed(c.downSpeed) }}</td>
              <td data-label="↑ 速度">{{ formatSpeed(c.upSpeed) }}</td>
              <td class="col-wide" data-label="↓ 流量">{{ formatBytes(c.download) }}</td>
              <td class="col-wide" data-label="↑ 流量">{{ formatBytes(c.upload) }}</td>
              <td class="col-wide muted" data-label="时长">{{ formatDuration(c.startMs, now) }}</td>
              <td data-label="来源" :title="c.metadata.process ? `${c.metadata.sourceIP} ${c.metadata.process}` : c.metadata.sourceIP">
                <button class="link" title="只看这台设备" @click="source = c.metadata.sourceIP">
                  {{ c.metadata.sourceIP }}
                </button>
                <span v-if="c.metadata.process" class="muted"> {{ c.metadata.process }}</span>
              </td>
              <td class="stack-action"><button class="small danger" title="断开" @click="closeOne(c.id)">×</button></td>
            </tr>
          </tbody>
        </table>
        <div v-if="visible.length > shown.length" class="more">
          <button @click="limit += PAGE">再显示 {{ Math.min(PAGE, visible.length - shown.length) }} 条（共 {{ visible.length }} 条）</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.count {
  font-size: 14px;
  font-weight: 400;
  display: inline-block;
  min-width: 6ch;
  font-variant-numeric: tabular-nums;
}

.table-card {
  padding: 0;
}

.location {
  display: block;
  color: var(--text-2);
  font-size: 12px;
  font-weight: 400;
  overflow: hidden;
  text-overflow: ellipsis;
}

.link {
  border: none;
  background: none;
  padding: 0;
  color: var(--accent);
}

.link:hover:not(:disabled) {
  text-decoration: underline;
}

.more {
  padding: 12px;
  text-align: center;
}

/* Fixed column widths, so live updates and filtering don't make the table jump. */
.conn-table {
  table-layout: fixed;
  min-width: 600px;
}

.conn-table td {
  overflow: hidden;
  text-overflow: ellipsis;
}

.w-host {
  width: 24%;
}

.w-rule {
  width: 17%;
}

.w-chain {
  width: 21%;
}

.w-type {
  width: 104px;
}

.w-num {
  width: 92px;
}

.w-time {
  width: 76px;
}

.w-source {
  width: 150px;
}

.w-action {
  width: 48px;
}

.source-select {
  width: 190px;
}

@media (max-width: 760px) {
  .toolbar > .source-select {
    flex: 1 1 140px;
    width: auto;
  }
}

@media (max-width: 640px) {
  .conn-table {
    min-width: 0;
  }

  .conn-table td {
    overflow: visible;
  }

  .conn-table .stack-title {
    display: block;
  }
}
</style>
