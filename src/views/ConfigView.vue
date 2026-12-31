<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { api, type Configs, type LogLevel, type Mode, type UpgradeChannel } from '../api/mihomo'
import { isNativeApp } from '../api/native'
import { appUpdateStatus, checkAppUpdate } from '../composables/appUpdate'
import { coreVersion, setCoreVersion } from '../composables/coreVersion'
import { normalizeTestTimeout, resetSettings, settings } from '../composables/settings'
import ThemeSwatches from '../components/ThemeSwatches.vue'
import { useBackendTask } from '../composables/useBackendTask'
import { attempt, toast } from '../composables/toast'
import { ApiError } from '../api/client'

const task = useBackendTask()
const config = ref<Configs | null>(null)
const loadFailed = ref(false)
const busy = ref('')
const otherPorts = [
  { key: 'port', label: 'HTTP' },
  { key: 'socks-port', label: 'SOCKS' },
  { key: 'redir-port', label: 'Redir' },
  { key: 'tproxy-port', label: 'TProxy' },
] as const
const portKeys = ['mixed-port', ...otherPorts.map((p) => p.key)] as const
type PortKey = (typeof portKeys)[number]

const ports = reactive<Record<PortKey, number | ''>>({
  'mixed-port': '',
  port: '',
  'socks-port': '',
  'redir-port': '',
  'tproxy-port': '',
})

const validPort = (port: number | ''): port is number =>
  port !== '' && Number.isInteger(port) && port >= 0 && port <= 65535

const otherPortsValid = computed(() => otherPorts.every((p) => validPort(ports[p.key])))
const otherPortChanges = computed(() => {
  const changes: Partial<Record<PortKey, number>> = {}
  if (!config.value) return changes
  for (const { key } of otherPorts) {
    const port = ports[key]
    if (validPort(port) && port !== (config.value[key] ?? 0)) changes[key] = port
  }
  return changes
})
const otherPortsChanged = computed(() => Object.keys(otherPortChanges.value).length > 0)

function saveTimeout(event: Event) {
  const input = event.target as HTMLInputElement
  settings.testTimeout = normalizeTestTimeout(input.valueAsNumber)
  input.value = String(settings.testTimeout)
}

async function load() {
  loadFailed.value = false
  try {
    config.value = await api.configs()
    for (const key of portKeys) ports[key] = config.value[key] ?? 0
  } catch (error) {
    if (!task.current()) return
    loadFailed.value = true
    toast(error instanceof Error ? error.message : String(error), 'error')
  }
}

onMounted(load)

async function patch(change: Record<string, unknown>, event?: Event) {
  const control = event?.target as HTMLInputElement | HTMLSelectElement | undefined
  if (control) control.disabled = true
  const ok = await attempt(() => api.patchConfigs(change), '已保存')
  if (!task.current()) return
  if (!ok && control instanceof HTMLInputElement) control.checked = !control.checked
  if (!ok && control instanceof HTMLSelectElement) control.value = config.value!['log-level']
  await load()
  if (control) control.disabled = false
}

async function run(key: string, action: () => Promise<unknown>, success: string, confirmText?: string) {
  if (confirmText && !confirm(confirmText)) return
  busy.value = key
  const ok = await attempt(action, success)
  if (ok && key !== 'restart' && task.current()) await load()
  busy.value = ''
}

const modes: { value: Mode; label: string }[] = [
  { value: 'rule', label: '规则' },
  { value: 'global', label: '全局' },
  { value: 'direct', label: '直连' },
]
const channels: { value: UpgradeChannel; label: string }[] = [
  { value: 'auto', label: '自动（跟当前版本）' },
  { value: 'release', label: '正式版' },
  { value: 'alpha', label: '测试版（alpha）' },
]
const channel = ref<UpgradeChannel>('auto')
const force = ref(false)
/** Progress line shown under the upgrade button. */
const upgradeNote = ref('')

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** After an upgrade mihomo restarts itself; wait until it answers again. */
async function waitForRestart(before: string): Promise<string> {
  const started = Date.now()
  let wentDown = false
  while (task.current() && Date.now() - started < 90_000) {
    await sleep(2000)
    if (!task.current()) break
    try {
      const { version } = await api.version(task)
      if (wentDown || version !== before || Date.now() - started > 10_000) return version
    } catch {
      wentDown = true
    }
  }
  return ''
}

async function upgradeCore() {
  const label = channels.find((c) => c.value === channel.value)?.label ?? ''
  const text = `把 mihomo 核心更新到最新${channel.value === 'auto' ? '' : label}版本？\n下载完成后核心会自动重启，现有连接会断开。`
  if (!confirm(text)) return
  const before = coreVersion.value
  busy.value = 'upgrade'
  upgradeNote.value = '正在下载新版本…'
  try {
    await api.upgradeCore(channel.value, force.value)
  } catch (error) {
    if (!task.current()) return
    const message = error instanceof Error ? error.message : String(error)
    upgradeNote.value = ''
    if (/already using latest version/i.test(message)) {
      toast(`已经是最新版本${before ? ` ${before}` : ''}，不需要更新`)
    } else if (error instanceof ApiError && error.status === 404) {
      toast('这个 mihomo 不支持在线更新核心', 'error')
    } else {
      toast(`更新失败：${message}`, 'error')
    }
    busy.value = ''
    return
  }
  upgradeNote.value = '新版本已下载，核心正在重启…'
  const after = await waitForRestart(before)
  if (!task.current()) return
  busy.value = ''
  upgradeNote.value = ''
  if (!after) {
    toast('核心重启后还没有响应，请稍后刷新页面看看', 'error')
    return
  }
  setCoreVersion(after)
  toast(after === before ? `核心已重启，版本 ${after}` : `已更新到 mihomo ${after}`)
  await load()
}

async function upgradeUI() {
  if (!confirm('让 mihomo 从 external-ui-url 重新下载面板？下载完成后刷新页面就是新版。')) return
  busy.value = 'ui'
  try {
    await api.upgradeUI()
    toast('面板已更新，刷新页面即可使用新版')
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    toast(
      error instanceof ApiError && error.status === 404
        ? '这个 mihomo 不支持在线更新面板'
        : `更新面板失败：${message}（需要在 mihomo 配置里设置 external-ui 和 external-ui-url）`,
      'error',
    )
  } finally {
    busy.value = ''
  }
}

const logLevels: LogLevel[] = ['debug', 'info', 'warning', 'error', 'silent']
</script>

<template>
  <div class="page">
    <div class="page-header">
      <h1>配置</h1>
    </div>

    <section class="card">
      <h2>运行中的设置</h2>
      <p class="muted note">这里的修改直接作用于正在运行的 mihomo，不会写回配置文件，重载或重启后恢复为文件里的值；端口填 0 表示关闭。</p>
      <div v-if="config" class="rows">
        <div class="row">
          <span>代理模式</span>
          <div class="segmented">
            <button
              v-for="m in modes"
              :key="m.value"
              :class="{ on: config.mode === m.value }"
              @click="patch({ mode: m.value })"
            >
              {{ m.label }}
            </button>
          </div>
        </div>
        <label class="row">
          <span>日志级别</span>
          <select
            :value="config['log-level']"
            @change="patch({ 'log-level': ($event.target as HTMLSelectElement).value }, $event)"
          >
            <option v-for="l in logLevels" :key="l" :value="l">{{ l }}</option>
          </select>
        </label>
        <div class="row">
          <span>混合端口（mixed-port）</span>
          <span class="inline">
            <input
              v-model.number="ports['mixed-port']"
              type="number" min="0" max="65535" required class="port"
              aria-label="混合端口" :aria-invalid="!validPort(ports['mixed-port'])"
            />
            <button
              class="small"
              :disabled="!validPort(ports['mixed-port']) || ports['mixed-port'] === (config['mixed-port'] ?? 0)"
              @click="patch({ 'mixed-port': ports['mixed-port'] })"
            >
              应用
            </button>
          </span>
          <span v-if="!validPort(ports['mixed-port'])" class="error" role="alert">请输入 0 到 65535 之间的整数</span>
        </div>
        <label class="row">
          <span>允许局域网连接（allow-lan）</span>
          <input type="checkbox" :checked="config['allow-lan']" @change="patch({ 'allow-lan': !config['allow-lan'] }, $event)" />
        </label>
        <label class="row">
          <span>IPv6</span>
          <input type="checkbox" :checked="config.ipv6" @change="patch({ ipv6: !config.ipv6 }, $event)" />
        </label>
        <label class="row">
          <span>TUN 模式</span>
          <input
            type="checkbox"
            :checked="config.tun?.enable"
            @change="patch({ tun: { enable: !config.tun?.enable } }, $event)"
          />
        </label>
        <div class="row">
          <span>其他端口</span>
          <div class="other-ports">
            <label v-for="p in otherPorts" :key="p.key" class="port-field">
              <span>{{ p.label }}</span>
              <input
                v-model.number="ports[p.key]"
                type="number" min="0" max="65535" required class="port"
                :aria-label="`${p.label} 端口`" :aria-invalid="!validPort(ports[p.key])"
              />
            </label>
            <button
              class="small"
              :disabled="!otherPortsValid || !otherPortsChanged"
              @click="patch(otherPortChanges)"
            >
              应用
            </button>
          </div>
          <span v-if="!otherPortsValid" class="error" role="alert">请输入 0 到 65535 之间的整数</span>
        </div>
      </div>
      <p v-else-if="loadFailed" class="empty">配置加载失败 <button @click="load">重试</button></p>
      <p v-else class="empty">加载中…</p>
    </section>

    <section class="card">
      <h2>维护</h2>
      <div class="toolbar actions">
        <button :disabled="!!busy" @click="run('reload', api.reloadConfigs, '已重新加载配置文件')">
          {{ busy === 'reload' ? '重载中…' : '重载配置文件' }}
        </button>
        <button :disabled="!!busy" @click="run('geo', api.updateGeo, 'GEO 数据库已更新')">
          {{ busy === 'geo' ? '更新中…' : '更新 GEO 数据库' }}
        </button>
        <button :disabled="!!busy" @click="run('fakeip', api.flushFakeIP, '已清空 FakeIP 缓存')">清空 FakeIP 缓存</button>
        <button :disabled="!!busy" @click="run('dns', api.flushDNS, '已清空 DNS 缓存')">清空 DNS 缓存</button>
        <button
          class="danger"
          :disabled="!!busy"
          @click="run('restart', api.restart, '已发送重启指令', '重启 mihomo 内核？现有连接会断开。')"
        >
          重启内核
        </button>
      </div>
    </section>

    <section class="card">
      <h2>更新核心</h2>
      <p class="muted note">让 mihomo 从 GitHub 下载最新核心并替换自己，完成后自动重启。如果 mihomo 是用 Docker 或软件包管理器装的，建议用原来的方式更新，不然重建容器或升级软件包时会被换回去。</p>
      <div class="rows">
        <div class="row">
          <span>当前版本</span>
          <span class="muted">{{ coreVersion || '—' }}</span>
        </div>
        <label class="row">
          <span>更新渠道</span>
          <select v-model="channel">
            <option v-for="c in channels" :key="c.value" :value="c.value">{{ c.label }}</option>
          </select>
        </label>
        <label class="row">
          <span>已是最新版本时也重新安装</span>
          <input v-model="force" type="checkbox" />
        </label>
      </div>
      <div class="toolbar actions">
        <button class="primary" :disabled="!!busy" @click="upgradeCore">
          {{ busy === 'upgrade' ? '更新中…' : '更新核心' }}
        </button>
        <span v-if="upgradeNote" class="muted">{{ upgradeNote }}</span>
        <button :disabled="!!busy" title="需要在 mihomo 配置里设置 external-ui 和 external-ui-url" @click="upgradeUI">
          {{ busy === 'ui' ? '下载中…' : '更新 mihomo 托管的面板' }}
        </button>
      </div>
    </section>

    <section class="card">
      <h2>面板设置</h2>
      <div class="rows">
        <div class="row theme-row">
          <span>外观主题</span>
          <ThemeSwatches />
        </div>
        <div v-if="isNativeApp()" class="row">
          <label class="inline">
            <input v-model="settings.autoCheckAppUpdate" type="checkbox" />
            自动检查安卓应用更新
          </label>
          <button :disabled="appUpdateStatus !== 'idle'" @click="checkAppUpdate()">
            {{ appUpdateStatus === 'checking' ? '检查中…' : appUpdateStatus === 'downloading' ? '下载中…' : '检查应用更新' }}
          </button>
        </div>
        <label class="row">
          <span>测速地址</span>
          <input v-model.trim="settings.testUrl" class="wide" />
        </label>
        <label class="row">
          <span>测速超时（毫秒）</span>
          <input :value="settings.testTimeout" type="number" min="500" step="500" class="port" @change="saveTimeout" />
        </label>
        <label class="row">
          <span>隐藏配置里标记 hidden 的代理组</span>
          <input v-model="settings.hideHiddenGroups" type="checkbox" />
        </label>
      </div>
      <div class="toolbar actions">
        <button class="small" @click="resetSettings">恢复默认</button>
      </div>
    </section>
  </div>
</template>

<style scoped>
.note {
  margin: 4px 0 8px;
  font-size: 12px;
}

.rows {
  display: flex;
  flex-direction: column;
}

.row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  padding: 10px 0;
  border-bottom: 1px solid var(--border);
}

.row:last-child {
  border-bottom: none;
}

.theme-row {
  flex-direction: column;
  align-items: stretch;
}

.inline {
  display: flex;
  gap: 6px;
  align-items: center;
}

.port {
  width: 110px;
}

.other-ports {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}

.port-field {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.port-field span {
  font-size: 13px;
  color: var(--text-2);
}

.port-field .port {
  width: 88px;
}

.error {
  width: 100%;
  color: var(--bad);
  font-size: 12px;
}

.wide {
  width: min(360px, 100%);
}

.actions {
  margin-top: 12px;
}

@media (max-width: 640px) {
  .other-ports {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    width: 100%;
    gap: 8px;
  }

  .port-field {
    flex-direction: column;
    align-items: stretch;
    gap: 4px;
  }

  .port-field .port {
    width: 100%;
  }

  .other-ports button {
    grid-column: 1 / -1;
    justify-self: end;
  }
}
</style>
