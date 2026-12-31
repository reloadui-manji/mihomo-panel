<script setup lang="ts">
import { ref, shallowRef } from 'vue'
import type { Connection, ConnectionsSnapshot, Memory, Traffic } from '../api/mihomo'
import ConnectionMap from '../components/ConnectionMap.vue'
import TrafficChart from '../components/TrafficChart.vue'
import { useStream } from '../composables/useStream'
import { formatBytes, formatSpeed } from '../format'

const POINTS = 60

const up = ref<number[]>([])
const down = ref<number[]>([])
const current = ref<Traffic>({ up: 0, down: 0 })
const memory = ref(0)
const totals = ref({ up: 0, down: 0 })
const connections = shallowRef<Connection[]>([])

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
    totals.value = { up: snap.uploadTotal, down: snap.downloadTotal }
    connections.value = snap.connections ?? []
  },
  ref({ interval: 3000 }),
)
</script>

<template>
  <div class="page">
    <h1>概览</h1>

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
        <div class="stat-value">{{ connections.length }}</div>
      </div>
      <div class="card">
        <div class="stat-label">内存占用</div>
        <div class="stat-value">{{ formatBytes(memory) }}</div>
      </div>
    </div>

    <div class="card">
      <div class="page-header chart-header">
        <h2>实时流量</h2>
        <span v-if="status === 'certificate'" class="muted">请到「添加 / 管理」核对证书指纹</span>
        <span v-else class="muted">{{ status === 'open' ? '最近 60 秒' : '正在连接…' }}</span>
      </div>
      <TrafficChart :up="up" :down="down" :size="POINTS" />
    </div>

    <ConnectionMap :connections="connections" />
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
