<script setup lang="ts">
import { ref, watch } from 'vue'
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
import { ApiCertificateError, mayNeedBrowserCertTrust } from '../api/client'
import { api } from '../api/mihomo'
import { isNativeApp, saveNativeText } from '../api/native'
import { toast } from '../composables/toast'

const router = useRouter()
const url = ref(activeBackend.value?.url ?? defaultBackendUrl())
const secret = ref(activeBackend.value?.secret ?? '')
const checking = ref(false)
const error = ref('')
const certHelpUrl = ref('')

watch(url, () => (certHelpUrl.value = ''))

const nativeApp = isNativeApp()
const APK_URL = 'https://reloadui-manji.github.io/mihomo-panel/mihomo-panel.apk'

function confirmCertificate(error: ApiCertificateError): boolean {
  const intro = error.changed
    ? '这个后端的证书和上次确认的不一样。可能是你换了证书，也可能有人在冒充它。'
    : '这个后端的证书不受系统信任（例如自签名证书）。'
  return confirm(
    `${intro}\n\nSHA-256 指纹：\n${error.fingerprint}\n\n` +
      '请和 mihomo 所用证书的指纹核对，完全一致才点「确定」。之后应用只信任这一张证书。',
  )
}

async function connect() {
  error.value = ''
  certHelpUrl.value = ''
  checking.value = true
  let normalized = ''
  try {
    normalized = normalizeUrl(url.value)
    const known = backends.value.find((b) => b.url === normalized)
    const backend = { url: normalized, secret: secret.value.trim(), fingerprint: known?.fingerprint }
    let version: string
    try {
      ;({ version } = await api.version({ backend }))
    } catch (e) {
      if (!(e instanceof ApiCertificateError)) throw e
      if (!confirmCertificate(e)) {
        error.value = '没有确认证书，未连接'
        return
      }
      backend.fingerprint = e.fingerprint
      ;({ version } = await api.version({ backend }))
    }
    saveBackend(backend)
    toast(`已连接 mihomo ${version}`)
    await router.push('/')
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
    if (normalized && mayNeedBrowserCertTrust(normalized, e)) certHelpUrl.value = normalized
  } finally {
    checking.value = false
  }
}

const fileInput = ref<HTMLInputElement | null>(null)

async function exportFile() {
  if (!confirm('导出的文件里有各个后端的密钥明文，请放在安全的地方。继续导出？')) return
  const text = exportBackends()
  if (nativeApp) {
    try {
      if (await saveNativeText(text, 'mihomo-panel-backends.json')) toast('已导出')
    } catch (e) {
      toast(`导出失败：${e instanceof Error ? e.message : String(e)}`, 'error')
    }
    return
  }
  const blob = new Blob([text], { type: 'application/json' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = 'mihomo-panel-backends.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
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
      <div v-if="certHelpUrl" class="cert-help" role="alert">
        <p>
          若控制器使用自签名证书或内网 IP（如 <code>{{ certHelpUrl }}</code>），浏览器会因证书不受信任而拦截请求。
          请先在新标签页打开该地址并在安全提示中选择继续访问以信任证书，再返回点击「连接」。
        </p>
        <div class="toolbar">
          <a class="button" :href="certHelpUrl" target="_blank" rel="noopener noreferrer">在新标签页打开并信任证书</a>
        </div>
      </div>
      <div class="toolbar">
        <button class="primary" type="submit" :disabled="checking">{{ checking ? '连接中…' : '连接' }}</button>
      </div>
      <p v-if="nativeApp" class="muted hint">
        需要在 mihomo 配置里开启 <code>external-controller</code>。应用可以连接 http 控制器；
        证书不受信任时，会先请你核对证书指纹。
      </p>
      <p v-else class="muted hint">
        需要在 mihomo 配置里开启 <code>external-controller</code>。如果面板和控制器不在同一个地址，浏览器会做跨域请求，
        mihomo 默认允许；在 HTTPS 页面上连接 HTTP 控制器、或证书不受信任时，浏览器会拦截连接。
        安卓手机可以用<a :href="APK_URL">应用版</a>，没有这些限制。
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
          <span v-if="b.fingerprint" class="pin" :title="`已确认的证书指纹：${b.fingerprint}`">已确认证书</span>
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

.cert-help {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border-radius: calc(var(--radius) - 2px);
  border: 1px solid var(--ok);
  background: var(--surface-2);
  font-size: 13px;
}

.cert-help p {
  margin: 0;
  color: var(--text);
}

.cert-help code {
  word-break: break-all;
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

.pin {
  font-size: 12px;
  color: var(--text-2);
  white-space: nowrap;
}

.url {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
