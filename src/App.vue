<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterLink, RouterView, useRoute, useRouter } from 'vue-router'
import { version as packageVersion } from '../package.json'
import { activeBackend, activeIndex, backends, selectBackend } from './api/backend'
import { appUpdateStatus, watchAppUpdates } from './composables/appUpdate'
import { coreVersion, watchCoreVersion } from './composables/coreVersion'
import { startLogs } from './composables/logs'
import { toasts } from './composables/toast'

const route = useRoute()
const router = useRouter()
const panelVersion = import.meta.env.VITE_PANEL_VERSION || `v${packageVersion}`

const links = [
  { to: '/', label: '概览' },
  { to: '/proxies', label: '代理' },
  { to: '/connections', label: '连接' },
  { to: '/rules', label: '规则' },
  { to: '/logs', label: '日志' },
  { to: '/config', label: '配置' },
]

// Remount views when credentials change without putting secrets in a Vue key.
const backendRevision = ref(0)
watch(activeBackend, () => backendRevision.value++, { deep: true })
watchCoreVersion()
watchAppUpdates()
// mihomo keeps no log history, so collect from the start.
startLogs()

function label(url: string): string {
  return url.replace(/^https?:\/\//, '')
}

/** Switch backend from the sidebar; leave the setup page for the overview. */
function switchTo(index: number) {
  if (index === activeIndex.value) return
  selectBackend(index)
  if (route.name === 'setup') router.push('/')
}

const statusText = computed(() => (coreVersion.value ? `mihomo ${coreVersion.value}` : '连接不上'))
</script>

<template>
  <div class="layout">
    <aside class="sidebar">
      <div class="brand">
        <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true">
          <rect width="32" height="32" rx="8" fill="var(--accent)" />
          <path d="M8 22V10l8 7 8-7v12" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        <span>mihomo panel <small title="面板版本">{{ panelVersion }}</small></span>
      </div>
      <nav>
        <RouterLink v-for="link in links" :key="link.to" :to="link.to" class="nav-link">{{ link.label }}</RouterLink>
      </nav>
      <div class="backends">
        <div class="backends-head">
          <span>后端</span>
          <RouterLink to="/setup" class="manage" :class="{ active: route.name === 'setup' }">添加 / 管理</RouterLink>
        </div>
        <RouterLink v-if="!backends.length" to="/setup" class="backend">
          <span class="dot off"></span>
          <span class="backend-text">
            <span>未连接</span>
            <small>点击设置后端</small>
          </span>
        </RouterLink>
        <button
          v-for="(b, index) in backends"
          :key="b.url"
          class="backend"
          :class="{ active: index === activeIndex }"
          :title="index === activeIndex ? b.url : `切换到 ${b.url}`"
          @click="switchTo(index)"
        >
          <span class="dot" :class="index === activeIndex ? (coreVersion ? 'ok' : 'bad') : 'off'"></span>
          <span class="backend-text">
            <span>{{ label(b.url) }}</span>
            <small v-if="index === activeIndex">{{ statusText }}</small>
          </span>
        </button>
      </div>
    </aside>
    <main class="content">
      <RouterView :key="backendRevision" />
    </main>
    <div class="toasts" aria-live="polite">
      <div v-if="appUpdateStatus === 'downloading'" class="toast">正在下载并校验应用更新…</div>
      <div v-for="t in toasts" :key="t.id" class="toast" :class="t.kind">{{ t.text }}</div>
    </div>
  </div>
</template>
