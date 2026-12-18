<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { api, type Connection, type ConnectionsSnapshot } from '../api/mihomo'
import { useStream } from '../composables/useStream'
import { attempt } from '../composables/toast'
import { formatBytes, formatDuration, formatSpeed } from '../format'

interface Row extends Connection {
  upSpeed: number
  downSpeed: number
}

type SortKey = 'start' | 'downSpeed' | 'upSpeed' | 'total'

const rows = shallowRef<Row[]>([])
const paused = ref(false)
const search = ref('')
const sortKey = ref<SortKey>('start')
/** Source device (client IP) to show; empty shows every device. */
const source = ref('')
/** Re-rendering thousands of live rows every second is slow, so cap them. */
const PAGE = 200
const limit = ref(PAGE)
const now = ref(Date.now())

let previous = new Map<string, Connection>()
let previousAt = 0

const { status } = useStream<ConnectionsSnapshot>(
  '/connections',
  (snap) => {
    const at = Date.now()
    const seconds = previousAt ? Math.max(0.5, (at - previousAt) / 1000) : 1
    const next = new Map<string, Connection>()
    const list: Row[] = []
    for (const c of snap.connections ?? []) {
      const before = previous.get(c.id)
      list.push({
        ...c,
        upSpeed: before ? Math.max(0, (c.upload - before.upload) / seconds) : 0,
        downSpeed: before ? Math.max(0, (c.download - before.download) / seconds) : 0,
      })
      next.set(c.id, c)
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
  const name = m.host || m.sniffHost || m.destinationIP
  return `${name}:${m.destinationPort}`
}

function chain(c: Connection): string {
  return [...c.chains].reverse().join(' → ')
}

function rule(c: Connection): string {
  return c.rulePayload ? `${c.rule}(${c.rulePayload})` : c.rule
}

/** Devices that have connections now, busiest first; keeps the chosen one listed. */
const sources = computed(() => {
  const counts = new Map<string, number>()
  for (const c of rows.value) {
    const ip = c.metadata.sourceIP
    if (ip) counts.set(ip, (counts.get(ip) ?? 0) + 1)
  }
  if (source.value && !counts.has(source.value)) counts.set(source.value, 0)
  return [...counts.entries()]
    .map(([ip, count]) => ({ ip, count }))
    .sort((a, b) => b.count - a.count || a.ip.localeCompare(b.ip, undefined, { numeric: true }))
})

const fromSource = computed(() =>
  source.value ? rows.value.filter((c) => c.metadata.sourceIP === source.value) : rows.value,
)

watch([search, source, sortKey], () => (limit.value = PAGE))

const visible = computed(() => {
  const q = search.value.trim().toLowerCase()
  const filtered = q
    ? fromSource.value.filter((c) =>
        [host(c), chain(c), rule(c), c.metadata.process ?? '', c.metadata.sourceIP].some((s) =>
          s.toLowerCase().includes(q),
        ),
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
      sorted.sort((a, b) => b.start.localeCompare(a.start))
  }
  return sorted
})

const shown = computed(() => visible.value.slice(0, limit.value))

async function closeOne(id: string) {
  await attempt(() => api.closeConnection(id))
}

async function closeAll() {
  if (source.value) {
    const ids = fromSource.value.map((c) => c.id)
    if (!confirm(`断开 ${source.value} 的 ${ids.length} 个连接？`)) return
    await attempt(() => Promise.all(ids.map((id) => api.closeConnection(id))), `已断开 ${source.value} 的连接`)
    return
  }
  if (!confirm(`断开全部 ${rows.value.length} 个连接？`)) return
  await attempt(() => api.closeAllConnections(), '已断开全部连接')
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
        <select v-model="source" title="按来源设备筛选">
          <option value="">全部设备</option>
          <option v-for="s in sources" :key="s.ip" :value="s.ip">{{ s.ip }}（{{ s.count }}）</option>
        </select>
        <input v-model="search" placeholder="搜索主机、规则、链路、进程" class="search" />
        <select v-model="sortKey">
          <option value="start">最新</option>
          <option value="downSpeed">下载速度</option>
          <option value="upSpeed">上传速度</option>
          <option value="total">总流量</option>
        </select>
        <button @click="paused = !paused">{{ paused ? '继续' : '暂停' }}</button>
        <button class="danger" :disabled="!fromSource.length" @click="closeAll">
          {{ source ? '断开该设备' : '全部断开' }}
        </button>
      </div>
    </div>

    <div class="card table-card">
      <p v-if="status !== 'open' && !rows.length" class="empty">正在连接…</p>
      <p v-else-if="!visible.length" class="empty">没有连接</p>
      <div v-else class="table-wrap">
        <table class="stack-table">
          <thead>
            <tr>
              <th>主机</th>
              <th class="col-wide">类型</th>
              <th>规则</th>
              <th>链路</th>
              <th>↓ 速度</th>
              <th>↑ 速度</th>
              <th class="col-wide">↓ 流量</th>
              <th class="col-wide">↑ 流量</th>
              <th class="col-wide">时长</th>
              <th>来源</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="c in shown" :key="c.id">
              <td class="host stack-title" :title="host(c)">{{ host(c) }}</td>
              <td class="col-wide" data-label="类型"><span class="badge">{{ c.metadata.network }}</span> <span class="muted">{{ c.metadata.type }}</span></td>
              <td data-label="规则">{{ rule(c) }}</td>
              <td data-label="链路">{{ chain(c) }}</td>
              <td data-label="↓ 速度">{{ formatSpeed(c.downSpeed) }}</td>
              <td data-label="↑ 速度">{{ formatSpeed(c.upSpeed) }}</td>
              <td class="col-wide" data-label="↓ 流量">{{ formatBytes(c.download) }}</td>
              <td class="col-wide" data-label="↑ 流量">{{ formatBytes(c.upload) }}</td>
              <td class="col-wide muted" data-label="时长">{{ formatDuration(c.start, now) }}</td>
              <td data-label="来源">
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
}


.table-card {
  padding: 0;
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

.host {
  max-width: 320px;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
