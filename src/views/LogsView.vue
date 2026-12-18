<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { LogEntry, LogLevel } from '../api/mihomo'
import { useStream } from '../composables/useStream'

interface Line extends LogEntry {
  id: number
  time: string
}

const MAX_LINES = 1000
const LEVEL_KEY = 'mihomo-panel:log-level'

const level = ref<LogLevel>((localStorage.getItem(LEVEL_KEY) as LogLevel | null) ?? 'info')
watch(level, (value) => localStorage.setItem(LEVEL_KEY, value))

const lines = ref<Line[]>([])
const paused = ref(false)
const search = ref('')
let nextId = 1

const query = computed(() => ({ level: level.value }))

const { status } = useStream<LogEntry>(
  '/logs',
  (entry) => {
    if (paused.value) return
    lines.value.unshift({ ...entry, id: nextId++, time: new Date().toLocaleTimeString() })
    if (lines.value.length > MAX_LINES) lines.value.length = MAX_LINES
  },
  query,
)

const visible = computed(() => {
  const q = search.value.trim().toLowerCase()
  return q ? lines.value.filter((l) => l.payload.toLowerCase().includes(q)) : lines.value
})

const levels: LogLevel[] = ['debug', 'info', 'warning', 'error']
</script>

<template>
  <div class="page">
    <div class="page-header">
      <h1>日志</h1>
      <div class="toolbar">
        <input v-model="search" placeholder="过滤日志" class="search" />
        <select v-model="level" title="日志级别">
          <option v-for="l in levels" :key="l" :value="l">{{ l }}</option>
        </select>
        <button @click="paused = !paused">{{ paused ? '继续' : '暂停' }}</button>
        <button @click="lines = []">清空</button>
      </div>
    </div>

    <div class="card log-card">
      <p v-if="!visible.length" class="empty">{{ status === 'open' ? '等待日志…' : '正在连接…' }}</p>
      <ol v-else class="log">
        <li v-for="line in visible" :key="line.id">
          <span class="muted time">{{ line.time }}</span>
          <span class="level" :class="line.type">{{ line.type }}</span>
          <span class="payload">{{ line.payload }}</span>
        </li>
      </ol>
    </div>
  </div>
</template>

<style scoped>
.search {
  width: 220px;
}

.log-card {
  padding: 8px 0;
}

.log {
  list-style: none;
  margin: 0;
  padding: 0;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
}

.log li {
  display: flex;
  gap: 10px;
  padding: 3px 16px;
}

.log li:hover {
  background: var(--surface-2);
}

.time {
  flex: none;
}

.level {
  flex: none;
  width: 56px;
  text-transform: uppercase;
  font-weight: 600;
}

.level.debug {
  color: var(--text-3);
}

.level.info {
  color: var(--accent);
}

.level.warning {
  color: var(--ok);
}

.level.error {
  color: var(--bad);
}

.payload {
  word-break: break-all;
}
</style>
