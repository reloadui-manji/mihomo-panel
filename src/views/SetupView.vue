<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import {
  activeBackend,
  backends,
  defaultBackendUrl,
  exportBackends,
  importBackends,
  normalizeUrl,
  removeBackend,
  saveBackend,
  selectBackend,
} from '../api/backend'
import { api } from '../api/mihomo'
import { toast } from '../composables/toast'

const router = useRouter()
const url = ref(activeBackend.value?.url ?? defaultBackendUrl())
const secret = ref(activeBackend.value?.secret ?? '')
const checking = ref(false)
const error = ref('')

async function connect() {
  error.value = ''
  checking.value = true
  const backend = { url: normalizeUrl(url.value), secret: secret.value.trim() }
  try {
    const { version } = await api.version({ backend })
    saveBackend(backend)
    toast(`已连接 mihomo ${version}`)
    await router.push('/')
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    checking.value = false
  }
}

const fileInput = ref<HTMLInputElement | null>(null)

function exportFile() {
  if (!confirm('导出的文件里有各个后端的密钥明文，请放在安全的地方。继续导出？')) return
  const blob = new Blob([exportBackends()], { type: 'application/json' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = 'mihomo-panel-backends.json'
  link.click()
  URL.revokeObjectURL(link.href)
}

async function importFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  try {
    const count = importBackends(await file.text())
    toast(`已导入 ${count} 个后端`)
  } catch (e) {
    toast(`导入失败：${e instanceof Error ? e.message : String(e)}`, 'error')
  }
}

function use(index: number) {
  selectBackend(index)
  router.push('/')
}
</script>

<template>
  <div class="page setup">
    <div class="page-header">
      <h1>连接 mihomo</h1>
    </div>

    <form class="card form" @submit.prevent="connect">
      <label>
        <span>控制器地址（external-controller）</span>
        <input v-model="url" placeholder="http://127.0.0.1:9090" required />
      </label>
      <label>
        <span>密钥（secret，没设置可留空）</span>
        <input v-model="secret" type="password" autocomplete="off" />
      </label>
      <p v-if="error" class="error">{{ error }}</p>
      <div class="toolbar">
        <button class="primary" type="submit" :disabled="checking">{{ checking ? '连接中…' : '连接' }}</button>
      </div>
      <p class="muted hint">
        需要在 mihomo 配置里开启 <code>external-controller</code>。如果面板和控制器不在同一个地址，浏览器会做跨域请求，
        mihomo 默认允许；在 HTTPS 页面上连接 HTTP 控制器会被浏览器拦截。
      </p>
    </form>

    <section class="card">
      <div class="section-head">
        <h2>已保存的后端</h2>
        <div class="toolbar">
          <button class="small" :disabled="!backends.length" @click="exportFile">导出</button>
          <button class="small" @click="fileInput?.click()">导入</button>
          <input ref="fileInput" type="file" accept=".json,application/json" hidden @change="importFile" />
        </div>
      </div>
      <p v-if="!backends.length" class="muted hint">还没有保存的后端，可以连接一个，或导入之前导出的文件。</p>
      <ul v-else class="list">
        <li v-for="(b, index) in backends" :key="b.url">
          <span class="dot" :class="b.url === activeBackend?.url ? 'ok' : 'off'"></span>
          <span class="url">{{ b.url }}</span>
          <button class="small" :disabled="b.url === activeBackend?.url" @click="use(index)">使用</button>
          <button class="small danger" @click="removeBackend(index)">删除</button>
        </li>
      </ul>
    </section>
  </div>
</template>

<style scoped>
.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.setup {
  max-width: 560px;
}

.form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  color: var(--text-2);
}

.error {
  color: var(--bad);
  margin: 0;
}

.hint {
  margin: 0;
  font-size: 12px;
}

.list {
  list-style: none;
  margin: 12px 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.list li {
  display: flex;
  align-items: center;
  gap: 8px;
}

.url {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
