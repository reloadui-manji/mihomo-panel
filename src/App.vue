<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterLink, RouterView, useRoute } from 'vue-router'
import { activeBackend } from './api/backend'
import { api } from './api/mihomo'
import { toasts } from './composables/toast'

const route = useRoute()
const version = ref('')

const links = [
  { to: '/', label: '概览' },
  { to: '/proxies', label: '代理' },
  { to: '/connections', label: '连接' },
  { to: '/rules', label: '规则' },
  { to: '/logs', label: '日志' },
  { to: '/config', label: '配置' },
]

watch(
  () => activeBackend.value?.url,
  async () => {
    version.value = ''
    if (!activeBackend.value) return
    try {
      version.value = (await api.version()).version
    } catch {
      version.value = ''
    }
  },
  { immediate: true },
)

const backendLabel = computed(() => activeBackend.value?.url.replace(/^https?:\/\//, '') ?? '未连接')
</script>

<template>
  <div class="layout">
    <aside class="sidebar">
      <div class="brand">
        <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true">
          <rect width="32" height="32" rx="8" fill="var(--accent)" />
          <path d="M8 22V10l8 7 8-7v12" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        <span>mihomo panel</span>
      </div>
      <nav>
        <RouterLink v-for="link in links" :key="link.to" :to="link.to" class="nav-link">{{ link.label }}</RouterLink>
      </nav>
      <RouterLink to="/setup" class="backend" :class="{ active: route.name === 'setup' }">
        <span class="dot" :class="version ? 'ok' : 'off'"></span>
        <span class="backend-text">
          <span>{{ backendLabel }}</span>
          <small v-if="version">mihomo {{ version }}</small>
          <small v-else>点击设置后端</small>
        </span>
      </RouterLink>
    </aside>
    <main class="content">
      <RouterView />
    </main>
    <div class="toasts">
      <div v-for="t in toasts" :key="t.id" class="toast" :class="t.kind">{{ t.text }}</div>
    </div>
  </div>
</template>
