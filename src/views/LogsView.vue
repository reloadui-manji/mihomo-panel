<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import type { LogEntry, LogLevel } from '../api/mihomo'
import { useStream } from '../composables/useStream'

interface Line extends LogEntry {
  id: number
  time: string
}

const MAX_LINES = 1000
/** Lines rendered at once; the rest stay in memory until asked for. */
const PAGE = 100
/** How often new lines are put on the page. */
const FLUSH_MS = 500
const LEVEL_KEY = 'mihomo-panel:log-level'

const level = ref<LogLevel>((localStorage.getItem(LEVEL_KEY) as LogLevel | null) ?? 'info')
watch(level, (value) => localStorage.setItem(LEVEL_KEY, value))

// Plain (non-deep) state: log lines never change after they arrive.
const lines = shallowRef<Line[]>([])
const paused = ref(false)
const search = ref('')
const limit = ref(PAGE)
let nextId = 1

// At debug level mihomo can send hundreds of lines a second. Collect them and
// update the page at most a few times a second instead of once per line.
let pending: Line[] = []
let flushTimer: ReturnType<typeof setTimeout> | undefined

function flush() {
  flushTimer = undefined
  if (!pending.length) return
  const merged = pending.reverse().concat(lines.value)
  pending = []
  if (merged.length > MAX_LINES) merged.length = MAX_LINES
  lines.value = merged
}

const query = computed(() => ({ level: level.value }))

// One formatter for every line: toLocaleTimeString() builds a new one each call.
const timeFormat = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })

const { status } = useStream<LogEntry>(
  '/logs',
  (entry) => {
    if (paused.value) return
    pending.push({ type: entry.type, payload: entry.payload, id: nextId++, time: timeFormat.format(Date.now()) })
    // During a flood only the newest MAX_LINES can ever be shown; drop the
    // rest now instead of holding them until the next flush.
    if (pending.length > MAX_LINES * 2) {
      pending = pending.slice(-MAX_LINES)
    }
    flushTimer ??= setTimeout(flush, FLUSH_MS)
  },
  query,
)

onBeforeUnmount(() => clearTimeout(flushTimer))

function clear() {
  pending = []
  lines.value = []
  limit.value = PAGE
}

watch(search, () => (limit.value = PAGE))

const matches = computed(() => {
  const q = search.value.trim().toLowerCase()
  return q ? lines.value.filter((l) => l.payload.toLowerCase().includes(q)) : lines.value
})

const visible = computed(() => matches.value.slice(0, limit.value))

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
        <button @click="clear">清空</button>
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
      <div v-if="matches.length > visible.length" class="more">
        <button @click="limit += PAGE">再显示 {{ Math.min(PAGE, matches.length - visible.length) }} 条（共 {{ matches.length }} 条）</button>
      </div>
    </div>
  </div>
</template>

<style scoped>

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
  /* Skip layout and paint for rows outside the window. */
  content-visibility: auto;
  contain-intrinsic-size: auto 20px;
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

.more {
  padding: 12px;
  text-align: center;
}

@media (max-width: 640px) {
  .time {
    display: none;
  }

  .log li {
    padding: 3px 12px;
  }

  .level {
    width: auto;
  }
}
</style>
