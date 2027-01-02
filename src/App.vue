<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink, RouterView, useRoute, useRouter } from 'vue-router'
import { version as packageVersion } from '../package.json'
import { activeBackend, activeIndex, backends, selectBackend } from './api/backend'
import ThemeSwatches from './components/ThemeSwatches.vue'
import { appUpdateStatus, watchAppUpdates } from './composables/appUpdate'
import { browserCertHintUrl, checkCoreVersion, coreVersion, watchCoreVersion } from './composables/coreVersion'
import { startLogs } from './composables/logs'
import { settings } from './composables/settings'
import { toast, toasts } from './composables/toast'
import { themeById } from './themes'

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
watchCoreVersion(() => {
  if (route.name !== 'setup') backendRevision.value++
})
watchAppUpdates()
// mihomo keeps no log history, so collect from the start.
startLogs()

const retrying = ref(false)
async function retryConnection() {
  if (retrying.value) return
  const target = browserCertHintUrl.value
  if (!target) return
  retrying.value = true
  try {
    const ok = await checkCoreVersion()
    if (activeBackend.value?.url !== target) return
    if (ok) {
      backendRevision.value++
      toast(`已连接 mihomo ${coreVersion.value}`)
    } else if (browserCertHintUrl.value) {
      toast(`仍无法连接到 ${target}，请确认已在浏览器中信任证书`, 'error')
    } else {
      // TLS succeeded, but mihomo rejected the request (e.g. 401 secret mismatch).
      backendRevision.value++
    }
  } finally {
    retrying.value = false
  }
}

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
const activeTheme = computed(() => themeById(settings.theme))
const themeOpen = ref(false)
const themeBox = ref<HTMLElement | null>(null)
const themeTrigger = ref<HTMLButtonElement | null>(null)

function onPointerDown(event: Event) {
  if (themeOpen.value && themeBox.value && !themeBox.value.contains(event.target as Node)) {
    themeOpen.value = false
  }
}

function onKeyDown(event: KeyboardEvent) {
  if (event.key === 'Escape' && themeOpen.value) {
    themeOpen.value = false
    themeTrigger.value?.focus()
  }
}

onMounted(() => {
  document.addEventListener('pointerdown', onPointerDown)
  document.addEventListener('keydown', onKeyDown)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onPointerDown)
  document.removeEventListener('keydown', onKeyDown)
})
</script>

<template>
  <div class="layout">
    <aside class="sidebar">
      <div class="brand">
        <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true">
          <rect width="32" height="32" rx="8" fill="var(--accent)" />
          <path d="M8 22V10l8 7 8-7v12" fill="none" stroke="var(--on-accent)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        <span>mihomo panel <small title="面板版本">{{ panelVersion }}</small></span>
      </div>
      <nav>
        <RouterLink v-for="link in links" :key="link.to" :to="link.to" class="nav-link">{{ link.label }}</RouterLink>
      </nav>
      <div ref="themeBox" class="sidebar-theme">
        <button
          ref="themeTrigger"
          type="button"
          class="theme-trigger"
          :aria-expanded="themeOpen"
          aria-haspopup="true"
          @click="themeOpen = !themeOpen"
        >
          <span class="theme-dots" aria-hidden="true">
            <i
              :style="{
                background:
                  activeTheme.id === 'system'
                    ? 'linear-gradient(135deg, #f5f6f8 0 50%, #1a1d23 50% 100%)'
                    : activeTheme.preview.bg,
                borderColor: activeTheme.preview.border,
              }"
            ></i>
            <i :style="{ background: activeTheme.preview.accent }"></i>
          </span>
          <span class="theme-label">主题</span>
          <span class="theme-current">{{ activeTheme.name }}</span>
        </button>
        <div v-if="themeOpen" class="theme-popover card" role="region" aria-label="快捷切换主题">
          <ThemeSwatches compact @select="themeOpen = false" />
        </div>
      </div>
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
      <section v-if="browserCertHintUrl && route.name !== 'setup'" class="card cert-banner" role="alert">
        <p>
          无法连接到 <code>{{ browserCertHintUrl }}</code>。若控制器使用自签名证书或内网 IP，浏览器会因证书不受信任而拦截连接，导致页面一直停留在「正在连接…」。
          请先在新标签页打开该地址并在安全提示中选择继续访问，再返回重试。
        </p>
        <div class="toolbar">
          <a class="button primary" :href="browserCertHintUrl" target="_blank" rel="noopener noreferrer">
            在新标签页打开并信任证书
          </a>
          <button type="button" :disabled="retrying" @click="retryConnection">
            {{ retrying ? '重连中…' : '已信任，重新连接' }}
          </button>
        </div>
      </section>
      <RouterView :key="backendRevision" />
    </main>
    <div class="toasts" aria-live="polite">
      <div v-if="appUpdateStatus === 'downloading'" class="toast">正在下载并校验应用更新…</div>
      <div v-for="t in toasts" :key="t.id" class="toast" :class="t.kind">{{ t.text }}</div>
    </div>
  </div>
</template>

<style scoped>
.sidebar-theme {
  position: relative;
}

.theme-trigger {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 7px 10px;
  font-size: 12px;
  background: var(--surface-2);
  border-color: var(--border);
  color: var(--text-2);
}

.theme-trigger:hover {
  color: var(--text);
}

.theme-dots {
  display: inline-flex;
  align-items: center;
}

.theme-dots i {
  display: block;
  width: 11px;
  height: 11px;
  border-radius: 50%;
  border: 1px solid transparent;
}

.theme-dots i + i {
  margin-left: -4px;
}

.theme-current {
  margin-left: auto;
  color: var(--text);
  font-weight: 500;
}

.theme-popover {
  position: absolute;
  left: 0;
  bottom: calc(100% + 8px);
  width: 248px;
  padding: 10px;
  z-index: 20;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.16);
}

.cert-banner {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-bottom: 16px;
  border-color: var(--ok);
}

.cert-banner p {
  margin: 0;
  color: var(--text);
}

.cert-banner code {
  word-break: break-all;
}

@media (max-width: 760px) {
  .sidebar-theme {
    display: none;
  }
}
</style>
