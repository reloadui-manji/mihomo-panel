<script setup lang="ts">
import { computed } from 'vue'
import type { Proxy } from '../api/mihomo'
import { delayClass, delayText } from '../format'

const props = defineProps<{
  group: Proxy
  proxies: Record<string, Proxy>
  delayOf: (name: string) => number
  sortByDelay: boolean
  open: boolean
  testing: boolean
  testingNodes: Set<string>
  failures?: Record<string, string>
}>()

const emit = defineEmits<{
  toggle: []
  test: []
  testNode: [name: string]
  select: [name: string]
}>()

const selectable = computed(() => props.group.type === 'Selector')

const members = computed(() => {
  const names = [...(props.group.all ?? [])]
  if (!props.sortByDelay) return names
  const rank = (name: string) => {
    const delay = props.delayOf(name)
    return delay > 0 ? delay : delay < 0 ? Number.MAX_SAFE_INTEGER : Number.MAX_SAFE_INTEGER - 1
  }
  return names.sort((a, b) => rank(a) - rank(b))
})

const nowDelay = computed(() => (props.group.now ? props.delayOf(props.group.now) : 0))

const TYPE_LABELS: Record<string, string> = {
  Selector: '手动选择',
  URLTest: '自动测速',
  Fallback: '故障转移',
  LoadBalance: '负载均衡',
  Relay: '链式代理',
}
</script>

<template>
  <section class="card group">
    <header class="group-header">
      <div class="title">
        <h2>
          <button class="group-toggle" :aria-expanded="open" @click="emit('toggle')">{{ group.name }}</button>
        </h2>
        <span class="badge">{{ TYPE_LABELS[group.type] ?? group.type }}</span>
        <span class="badge">{{ group.all?.length ?? 0 }}</span>
      </div>
      <div class="now">
        <span class="now-name">{{ group.now || '—' }}</span>
        <span v-if="group.now && nowDelay" :class="delayClass(nowDelay)">{{ delayText(nowDelay) }}</span>
        <button class="small" :aria-label="`${group.name} 整组${testing ? '测速中…' : '测速'}`" :disabled="testing" @click="emit('test')">
          {{ testing ? '测速中…' : '测速' }}
        </button>
        <span class="chevron" :class="{ open }" aria-hidden="true">›</span>
      </div>
    </header>

    <div v-if="open" class="nodes">
      <div
        v-for="name in members"
        :key="name"
        class="node"
        :class="{ current: name === group.now, selectable }"
      >
        <button
          class="node-name"
          :disabled="!selectable"
          :aria-pressed="name === group.now"
          :title="selectable ? `切换到 ${name}` : '此类型的组由 mihomo 自动选择'"
          @click="emit('select', name)"
        >{{ name }}</button>
        <span class="node-meta">
          <span class="muted">{{ proxies[name]?.type ?? '' }}</span>
          <span v-if="proxies[name]?.udp" class="badge">UDP</span>
        </span>
        <button
          class="node-delay"
          :class="delayClass(delayOf(name))"
          :disabled="testingNodes.has(name)"
          :aria-label="`${name}，${testingNodes.has(name) ? '测速中…' : delayText(delayOf(name))}，单独测速`"
          :title="failures?.[name] ?? '单独测速'"
          @click="emit('testNode', name)"
        >
          {{ testingNodes.has(name) ? '…' : delayText(delayOf(name)) }}
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.group {
  padding: 0;
}

.group-header {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px;
  flex-wrap: wrap;
}

.title,
.now {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.title h2 {
  min-width: 0;
}

.group-toggle,
.node-name,
.node-delay {
  padding: 0;
  min-height: 0;
  border: 0;
  background: none;
}

.group-toggle,
.node-name {
  display: block;
  max-width: 100%;
  text-align: left;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Keep the whole header/card clickable, with the test button above it. */
.group-toggle::after,
.node-name::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: calc(var(--radius) - 2px);
}

.now button,
.node-delay {
  position: relative;
}

.now-name {
  color: var(--text-2);
  max-width: 180px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.chevron {
  display: inline-block;
  transition: transform 0.15s;
  color: var(--text-3);
  font-size: 18px;
}

.chevron.open {
  transform: rotate(90deg);
}

.nodes {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 8px;
  padding: 0 16px 16px;
}

.node {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 4px 6px;
  padding: 8px 10px;
  background: var(--surface-2);
  border: 1px solid transparent;
  border-radius: calc(var(--radius) - 2px);
}

.node.selectable:hover {
  border-color: var(--accent);
}

.node.current {
  border-color: var(--accent);
  background: var(--accent-soft);
}

.node-name {
  grid-column: 1 / -1;
  font-weight: 500;
  opacity: 1;
}

.node-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  overflow: hidden;
}

.node-meta .muted {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.node-delay {
  min-width: 48px;
  min-height: 28px;
  font-size: 12px;
  text-align: right;
  font-variant-numeric: tabular-nums;
}

@media (max-width: 640px) {
  .group-header {
    padding: 12px;
  }

  .now {
    width: 100%;
  }

  .now-name {
    flex: 1;
    max-width: none;
  }

  .nodes {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
    padding: 0 12px 12px;
  }
}
</style>
