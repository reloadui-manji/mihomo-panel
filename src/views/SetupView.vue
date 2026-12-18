<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import {
  activeBackend,
  backends,
  defaultBackendUrl,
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

    <section v-if="backends.length" class="card">
      <h2>已保存的后端</h2>
      <ul class="list">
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
