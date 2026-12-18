<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { api, type ConnectionsSnapshot, type Memory, type Mode, type Traffic } from '../api/mihomo'
import TrafficChart from '../components/TrafficChart.vue'
import { useStream } from '../composables/useStream'
import { attempt } from '../composables/toast'
import { formatBytes, formatSpeed } from '../format'

const POINTS = 60

const up = ref<number[]>([])
const down = ref<number[]>([])
const current = ref<Traffic>({ up: 0, down: 0 })
const memory = ref(0)
const totals = ref({ up: 0, down: 0, connections: 0 })
const mode = ref<Mode | ''>('')

function push(series: number[], value: number) {
  series.push(value)
  if (series.length > POINTS) series.shift()
}

const { status } = useStream<Traffic>('/traffic', (t) => {
  current.value = t
  push(up.value, t.up)
  push(down.value, t.down)
})

useStream<Memory>('/memory', (m) => {
  memory.value = m.inuse
})

useStream<ConnectionsSnapshot>(
  '/connections',
  (snap) => {
    totals.value = {
      up: snap.uploadTotal,
      down: snap.downloadTotal,
      connections: snap.connections?.length ?? 0,
    }
  },
  ref({ interval: 3000 }),
)

onMounted(async () => {
  await attempt(async () => {
    mode.value = (await api.configs()).mode
  })
})

const modes: { value: Mode; label: string }[] = [
  { value: 'rule', label: '规则' },
  { value: 'global', label: '全局' },
  { value: 'direct', label: '直连' },
]

async function setMode(value: Mode) {
  const ok = await attempt(() => api.patchConfigs({ mode: value }), `已切换为${modes.find((m) => m.value === value)?.label}模式`)
  if (ok) mode.value = value
}
</script>

<template>
  <div class="page">
    <div class="page-header">
      <h1>概览</h1>
      <div class="toolbar">
        <span class="muted">代理模式</span>
        <div class="segmented">
          <button v-for="m in modes" :key="m.value" :class="{ on: mode === m.value }" @click="setMode(m.value)">
            {{ m.label }}
          </button>
        </div>
      </div>
    </div>

    <div class="grid">
      <div class="card">
        <div class="stat-label">下载速度</div>
        <div class="stat-value down">{{ formatSpeed(current.down) }}</div>
      </div>
      <div class="card">
        <div class="stat-label">上传速度</div>
        <div class="stat-value up">{{ formatSpeed(current.up) }}</div>
      </div>
      <div class="card">
        <div class="stat-label">下载总量</div>
        <div class="stat-value">{{ formatBytes(totals.down) }}</div>
      </div>
      <div class="card">
        <div class="stat-label">上传总量</div>
        <div class="stat-value">{{ formatBytes(totals.up) }}</div>
      </div>
      <div class="card">
        <div class="stat-label">活动连接</div>
        <div class="stat-value">{{ totals.connections }}</div>
      </div>
      <div class="card">
        <div class="stat-label">内存占用</div>
        <div class="stat-value">{{ formatBytes(memory) }}</div>
      </div>
    </div>

    <div class="card">
      <div class="page-header chart-header">
        <h2>实时流量</h2>
        <span class="muted">{{ status === 'open' ? '最近 60 秒' : '正在连接…' }}</span>
      </div>
      <TrafficChart :up="up" :down="down" :size="POINTS" />
    </div>
  </div>
</template>

<style scoped>
.stat-value.up {
  color: var(--up);
}

.stat-value.down {
  color: var(--down);
}

.chart-header {
  margin-bottom: 12px;
}
</style>
