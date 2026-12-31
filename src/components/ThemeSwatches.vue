<script setup lang="ts">
import { settings } from '../composables/settings'
import { THEMES, type ThemeId } from '../themes'

defineProps<{ compact?: boolean }>()
const emit = defineEmits<{ select: [theme: ThemeId] }>()

const TONE_LABELS = { auto: '自动', light: '浅色', dark: '深色' } as const

function choose(id: ThemeId) {
  settings.theme = id
  emit('select', id)
}
</script>

<template>
  <div class="theme-grid" :class="{ compact }" role="group" aria-label="选择主题">
    <button
      v-for="t in THEMES"
      :key="t.id"
      type="button"
      class="theme-card"
      :class="{ active: settings.theme === t.id }"
      :aria-pressed="settings.theme === t.id"
      @click="choose(t.id)"
    >
      <span
        v-if="t.id === 'system'"
        class="swatch split"
        aria-hidden="true"
        :style="{ borderColor: t.preview.border }"
      >
        <i class="dot" :style="{ background: t.preview.accent }"></i>
      </span>
      <span
        v-else
        class="swatch"
        aria-hidden="true"
        :style="{ background: t.preview.bg, borderColor: t.preview.border }"
      >
        <span class="mini-side" :style="{ background: t.preview.surface, borderColor: t.preview.border }"></span>
        <span class="mini-main">
          <span class="mini-card" :style="{ background: t.preview.surface, borderColor: t.preview.border }">
            <i class="mini-bar" :style="{ background: t.preview.accent }"></i>
            <span class="mini-dots">
              <i :style="{ background: t.preview.down }"></i>
              <i :style="{ background: t.preview.up }"></i>
            </span>
          </span>
        </span>
      </span>
      <span class="meta">
        <span class="name">{{ t.name }}</span>
        <span v-if="!compact" class="tone">{{ TONE_LABELS[t.tone] }}</span>
      </span>
    </button>
  </div>
</template>

<style scoped>
.theme-grid {
  display: grid;
  grid-template-columns: repeat(9, minmax(0, 1fr));
  gap: 8px;
  width: 100%;
}

@media (max-width: 1240px) {
  .theme-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

.theme-grid.compact {
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}

.theme-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 6px;
  text-align: left;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: calc(var(--radius) - 2px);
  color: var(--text);
  min-height: 0;
}

.theme-card:hover {
  border-color: var(--accent);
  color: var(--text);
}

.theme-card:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.theme-card.active {
  border-color: var(--accent);
  background: var(--accent-soft);
  box-shadow: inset 0 0 0 1px var(--accent);
}

.swatch {
  display: flex;
  width: 100%;
  height: 44px;
  border-radius: 5px;
  border: 1px solid transparent;
  overflow: hidden;
}

.compact .swatch {
  height: 30px;
}

.swatch.split {
  position: relative;
  background: linear-gradient(135deg, #f5f6f8 0 50%, #1a1d23 50% 100%);
  align-items: center;
  justify-content: center;
}

.swatch.split .dot {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  box-shadow: 0 0 0 2px #ffffff;
}

.compact .swatch.split .dot {
  width: 9px;
  height: 9px;
  box-shadow: 0 0 0 1.5px #ffffff;
}

.mini-side {
  width: 24%;
  height: 100%;
  border-right: 1px solid transparent;
}

.mini-main {
  flex: 1;
  padding: 6px;
  display: flex;
  align-items: stretch;
}

.compact .mini-main {
  padding: 4px;
}

.mini-card {
  flex: 1;
  border-radius: 3px;
  border: 1px solid transparent;
  padding: 4px 5px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}

.compact .mini-card {
  padding: 3px;
}

.mini-bar {
  display: block;
  width: 62%;
  height: 4px;
  border-radius: 2px;
}

.mini-dots {
  display: flex;
  gap: 3px;
}

.mini-dots i {
  display: block;
  width: 5px;
  height: 5px;
  border-radius: 50%;
}

.compact .mini-dots i {
  width: 4px;
  height: 4px;
}

.meta {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 4px;
  padding: 0 2px;
}

.name {
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.active .name {
  color: var(--accent);
  font-weight: 600;
}

.tone {
  font-size: 11px;
  color: var(--text-3);
  flex: none;
}

.compact .meta {
  justify-content: center;
}

@media (max-width: 420px) {
  .theme-grid:not(.compact) {
    gap: 6px;
  }

  .theme-grid:not(.compact) .theme-card {
    padding: 5px;
  }

  .theme-grid:not(.compact) .tone {
    display: none;
  }

  .theme-grid:not(.compact) .meta {
    justify-content: center;
  }
}
</style>
