import { onScopeDispose, ref, watch } from 'vue'
import { activeBackend } from '../api/backend'
import { mayNeedBrowserCertTrust } from '../api/client'
import { api } from '../api/mihomo'

/** Version of the mihomo core behind the active backend; empty when unreachable. */
export const coreVersion = ref('')
/** Active HTTPS controller URL when a web fetch failed and may need browser certificate trust. */
export const browserCertHintUrl = ref('')

let sequence = 0
let rechecking = false

export function setCoreVersion(version: string) {
  sequence++
  coreVersion.value = version
  if (version) browserCertHintUrl.value = ''
}

/** Check the active backend's version and update the browser certificate hint. */
export async function checkCoreVersion(): Promise<boolean> {
  const backend = activeBackend.value
  setCoreVersion('')
  if (!backend) {
    browserCertHintUrl.value = ''
    return false
  }
  if (browserCertHintUrl.value !== backend.url) browserCertHintUrl.value = ''
  const current = sequence
  try {
    const { version } = await api.version({ backend })
    if (current === sequence && backend === activeBackend.value) {
      setCoreVersion(version)
      return true
    }
  } catch (error) {
    if (current === sequence && backend === activeBackend.value) {
      browserCertHintUrl.value = mayNeedBrowserCertTrust(backend.url, error) ? backend.url : ''
    }
  }
  return false
}

/** Coalesced recheck used after a stream opens while the certificate hint is shown. */
export async function recheckCertHint(url: string): Promise<boolean> {
  if (browserCertHintUrl.value !== url || rechecking) return false
  rechecking = true
  try {
    return await checkCoreVersion()
  } finally {
    rechecking = false
  }
}

/** Follow the active backend; call from the app shell's setup. */
export function watchCoreVersion(onRecover?: () => void): void {
  watch(
    activeBackend,
    () => {
      browserCertHintUrl.value = ''
      void checkCoreVersion()
    },
    { immediate: true, deep: true },
  )

  async function onVisible() {
    const target = browserCertHintUrl.value
    if (!document.hidden && target && (await recheckCertHint(target))) {
      onRecover?.()
    }
  }
  document.addEventListener('visibilitychange', onVisible)
  onScopeDispose(() => document.removeEventListener('visibilitychange', onVisible))
}
