import { registerPlugin } from '@capacitor/core'
import { onMounted, onScopeDispose, ref } from 'vue'
import { isNativeApp } from '../api/native'
import { settings } from './settings'
import { toast } from './toast'

const AppUpdate = registerPlugin<{
  check(): Promise<{ current: string; latest?: string; needsPermission?: boolean }>
  install(): Promise<void>
}>('AppUpdate')

export const appUpdateStatus = ref<'idle' | 'checking' | 'downloading'>('idle')
let nextCheck = 0

export async function checkAppUpdate(automatic = false) {
  if (!isNativeApp() || appUpdateStatus.value !== 'idle') return
  if (automatic && (!settings.autoCheckAppUpdate || document.hidden || Date.now() < nextCheck)) return
  appUpdateStatus.value = 'checking'
  try {
    const { current, latest, needsPermission } = await AppUpdate.check()
    if (automatic && (document.hidden || !settings.autoCheckAppUpdate)) return
    nextCheck = Date.now() + 6 * 60 * 60_000
    if (!latest) {
      if (!automatic) toast(`安卓应用已是最新版本 v${current}`)
      return
    }
    const permission = needsPermission ? '\n请在系统设置中允许本应用安装未知应用，返回后继续下载。' : ''
    if (!confirm(`发现安卓应用新版本 v${latest}（当前 v${current}），下载并安装？${permission}`)) return
    appUpdateStatus.value = 'downloading'
    await AppUpdate.install()
  } catch (error) {
    if (automatic && appUpdateStatus.value === 'checking') {
      nextCheck = Date.now() + 15 * 60_000
    } else {
      toast(error instanceof Error ? error.message : String(error), 'error')
    }
  } finally {
    appUpdateStatus.value = 'idle'
  }
}

export function watchAppUpdates() {
  if (!isNativeApp()) return
  const check = () => void checkAppUpdate(true)
  onMounted(check)
  document.addEventListener('visibilitychange', check)
  onScopeDispose(() => document.removeEventListener('visibilitychange', check))
}
