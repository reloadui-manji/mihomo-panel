<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { activeBackend } from '../api/backend'
import { api, type Configs, type LogLevel, type Mode, type UpgradeChannel } from '../api/mihomo'
import { coreVersion, refreshCoreVersion } from '../composables/coreVersion'
import { resetSettings, settings } from '../composables/settings'
import { attempt, toast } from '../composables/toast'
import { ApiError } from '../api/client'

const config = ref<Configs | null>(null)
const busy = ref('')
const mixedPort = ref<number | null>(null)

async function load() {
  try {
    config.value = await api.configs()
    mixedPort.value = config.value['mixed-port'] ?? null
  } catch (error) {
    toast(error instanceof Error ? error.message : String(error), 'error')
  }
}

onMounted(load)
watch(() => activeBackend.value?.url, load)

async function patch(change: Record<string, unknown>) {
  const ok = await attempt(() => api.patchConfigs(change), '已保存')
  await load()
  return ok
}

async function run(key: string, action: () => Promise<unknown>, success: string, confirmText?: string) {
  if (confirmText && !confirm(confirmText)) return
  busy.value = key
  await attempt(action, success)
  busy.value = ''
  await load()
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
  while (Date.now() - started < 90_000) {
    await sleep(2000)
    try {
      const { version } = await api.version()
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
    const message = error instanceof Error ? error.message : String(error)
    if (/already using latest version/i.test(message)) {
      upgradeNote.value = ''
      toast(`已经是最新版本${before ? ` ${before}` : ''}，不需要更新`)
    } else if (error instanceof ApiError && error.status === 404) {
      upgradeNote.value = ''
      toast('这个 mihomo 不支持在线更新核心', 'error')
    } else {
      upgradeNote.value = ''
      toast(`更新失败：${message}`, 'error')
    }
    busy.value = ''
    return
  }
  upgradeNote.value = '新版本已下载，核心正在重启…'
  const after = await waitForRestart(before)
  busy.value = ''
  if (!after) {
    upgradeNote.value = ''
    toast('核心重启后还没有响应，请稍后刷新页面看看', 'error')
    return
  }
  upgradeNote.value = ''
  await refreshCoreVersion()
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
      <p class="muted note">这里的修改直接作用于正在运行的 mihomo，不会写回配置文件，重载或重启后恢复为文件里的值。</p>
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
        <div class="row">
          <span>日志级别</span>
          <select :value="config['log-level']" @change="patch({ 'log-level': ($event.target as HTMLSelectElement).value })">
            <option v-for="l in logLevels" :key="l" :value="l">{{ l }}</option>
          </select>
        </div>
        <div class="row">
          <span>混合端口（mixed-port）</span>
          <span class="inline">
            <input v-model.number="mixedPort" type="number" min="0" max="65535" class="port" />
            <button
              class="small"
              :disabled="mixedPort === (config['mixed-port'] ?? null)"
              @click="patch({ 'mixed-port': mixedPort ?? 0 })"
            >
              应用
            </button>
          </span>
        </div>
        <div class="row">
          <span>允许局域网连接（allow-lan）</span>
          <input type="checkbox" :checked="config['allow-lan']" @change="patch({ 'allow-lan': !config['allow-lan'] })" />
        </div>
        <div class="row">
          <span>IPv6</span>
          <input type="checkbox" :checked="config.ipv6" @change="patch({ ipv6: !config.ipv6 })" />
        </div>
        <div class="row">
          <span>TUN 模式</span>
          <input
            type="checkbox"
            :checked="config.tun?.enable"
            @change="patch({ tun: { enable: !config.tun?.enable } })"
          />
        </div>
        <div class="row muted">
          <span>其他端口</span>
          <span>
            HTTP {{ config.port || '—' }} · SOCKS {{ config['socks-port'] || '—' }} · Redir
            {{ config['redir-port'] || '—' }} · TProxy {{ config['tproxy-port'] || '—' }}
          </span>
        </div>
      </div>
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
        <label class="row">
          <span>测速地址</span>
          <input v-model.trim="settings.testUrl" class="wide" />
        </label>
        <label class="row">
          <span>测速超时（毫秒）</span>
          <input v-model.number="settings.testTimeout" type="number" min="500" step="500" class="port" />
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

.inline {
  display: flex;
  gap: 6px;
  align-items: center;
}

.port {
  width: 110px;
}

.wide {
  width: min(360px, 100%);
}

.actions {
  margin-top: 12px;
}
</style>
