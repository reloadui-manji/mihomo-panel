<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { LogLevel } from '../api/mihomo'
import { clearLogs, logLevel as level, logLines as lines, logsPaused as paused, logStatus as status, startLogs } from '../composables/logs'

/** Lines rendered at once; the rest stay in memory until asked for. */
const PAGE = 100

startLogs()

const search = ref('')
const limit = ref(PAGE)

function clear() {
  clearLogs()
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
      <p v-if="!visible.length" class="empty">
        <template v-if="search.trim() && lines.length">没有匹配的日志</template>
        <template v-else-if="status === 'open'">
          已连接，还没有新的 {{ level }} 级别以上的日志。mihomo 只推送新产生的日志，不保留历史；面板打开期间会一直在后台收集。
        </template>
        <template v-else-if="status === 'certificate'">请到「添加 / 管理」核对证书指纹</template>
        <template v-else>正在连接…</template>
      </p>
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
