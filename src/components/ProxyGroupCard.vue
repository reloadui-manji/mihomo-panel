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
    <header class="group-header" @click="emit('toggle')">
      <div class="title">
        <h2>{{ group.name }}</h2>
        <span class="badge">{{ TYPE_LABELS[group.type] ?? group.type }}</span>
        <span class="badge">{{ group.all?.length ?? 0 }}</span>
      </div>
      <div class="now">
        <span class="now-name">{{ group.now || '—' }}</span>
        <span v-if="group.now && nowDelay" :class="delayClass(nowDelay)">{{ delayText(nowDelay) }}</span>
        <button class="small" :disabled="testing" @click.stop="emit('test')">{{ testing ? '测速中…' : '测速' }}</button>
        <span class="chevron" :class="{ open }">›</span>
      </div>
    </header>

    <div v-if="open" class="nodes">
      <button
        v-for="name in members"
        :key="name"
        class="node"
        :class="{ current: name === group.now, selectable, locked: !selectable }"
        :aria-disabled="!selectable"
        :title="selectable ? `切换到 ${name}` : '此类型的组由 mihomo 自动选择'"
        @click="emit('select', name)"
      >
        <span class="node-name">{{ name }}</span>
        <span class="node-meta">
          <span class="muted">{{ proxies[name]?.type ?? '' }}</span>
          <span v-if="proxies[name]?.udp" class="badge">UDP</span>
          <span
            class="node-delay"
            :class="delayClass(delayOf(name))"
            role="button"
            :title="failures?.[name] ?? '单独测速'"
            @click.stop="emit('testNode', name)"
          >
            {{ testingNodes.has(name) ? '…' : delayText(delayOf(name)) }}
          </span>
        </span>
      </button>
    </div>
  </section>
</template>

<style scoped>
.group {
  padding: 0;
}

.group-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px;
  cursor: pointer;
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
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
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
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 4px;
  text-align: left;
  padding: 8px 10px;
  background: var(--surface-2);
  border-color: transparent;
  white-space: normal;
}

/* Automatic groups: the node isn't selectable, but its latency still is testable. */
.node.locked {
  cursor: default;
}

.node.locked:hover:not(:disabled) {
  border-color: transparent;
  color: inherit;
}

.node.locked.current:hover:not(:disabled) {
  border-color: var(--accent);
}

.node.current {
  border-color: var(--accent);
  background: var(--accent-soft);
}

.node-name {
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.node-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
}

.node-delay {
  margin-left: auto;
  cursor: pointer;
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
