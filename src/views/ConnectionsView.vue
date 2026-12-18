<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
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

const visible = computed(() => {
  const q = search.value.trim().toLowerCase()
  const filtered = q
    ? rows.value.filter((c) =>
        [host(c), chain(c), rule(c), c.metadata.process ?? '', c.metadata.sourceIP].some((s) =>
          s.toLowerCase().includes(q),
        ),
      )
    : rows.value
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

async function closeOne(id: string) {
  await attempt(() => api.closeConnection(id))
}

async function closeAll() {
  if (!confirm(`断开全部 ${rows.value.length} 个连接？`)) return
  await attempt(() => api.closeAllConnections(), '已断开全部连接')
}
</script>

<template>
  <div class="page">
    <div class="page-header">
      <h1>连接 <span class="muted count">{{ rows.length }}</span></h1>
      <div class="toolbar">
        <input v-model="search" placeholder="搜索主机、规则、链路、进程" class="search" />
        <select v-model="sortKey">
          <option value="start">最新</option>
          <option value="downSpeed">下载速度</option>
          <option value="upSpeed">上传速度</option>
          <option value="total">总流量</option>
        </select>
        <button @click="paused = !paused">{{ paused ? '继续' : '暂停' }}</button>
        <button class="danger" :disabled="!rows.length" @click="closeAll">全部断开</button>
      </div>
    </div>

    <div class="card table-card">
      <p v-if="status !== 'open' && !rows.length" class="empty">正在连接…</p>
      <p v-else-if="!visible.length" class="empty">没有连接</p>
      <div v-else class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>主机</th>
              <th>类型</th>
              <th>规则</th>
              <th>链路</th>
              <th>↓ 速度</th>
              <th>↑ 速度</th>
              <th>↓ 流量</th>
              <th>↑ 流量</th>
              <th>时长</th>
              <th>来源</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="c in visible" :key="c.id">
              <td class="host" :title="host(c)">{{ host(c) }}</td>
              <td><span class="badge">{{ c.metadata.network }}</span> <span class="muted">{{ c.metadata.type }}</span></td>
              <td>{{ rule(c) }}</td>
              <td>{{ chain(c) }}</td>
              <td>{{ formatSpeed(c.downSpeed) }}</td>
              <td>{{ formatSpeed(c.upSpeed) }}</td>
              <td>{{ formatBytes(c.download) }}</td>
              <td>{{ formatBytes(c.upload) }}</td>
              <td class="muted">{{ formatDuration(c.start, now) }}</td>
              <td class="muted">{{ c.metadata.process || c.metadata.sourceIP }}</td>
              <td><button class="small danger" title="断开" @click="closeOne(c.id)">×</button></td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>
</template>

<style scoped>
.count {
  font-size: 14px;
  font-weight: 400;
}

.search {
  width: 240px;
}

.table-card {
  padding: 0;
}

.host {
  max-width: 320px;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
