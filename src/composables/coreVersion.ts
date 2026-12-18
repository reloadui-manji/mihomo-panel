import { ref, watch } from 'vue'
import { activeBackend } from '../api/backend'
import { api } from '../api/mihomo'

/** Version of the mihomo core behind the active backend; empty when unreachable. */
export const coreVersion = ref('')

export async function refreshCoreVersion(): Promise<string> {
  if (!activeBackend.value) {
    coreVersion.value = ''
    return ''
  }
  try {
    coreVersion.value = (await api.version()).version
  } catch {
    coreVersion.value = ''
  }
  return coreVersion.value
}

/** Follow the active backend; call from the app shell's setup. */
export function watchCoreVersion(): void {
  watch(
    () => activeBackend.value?.url,
    () => {
      coreVersion.value = ''
      void refreshCoreVersion()
    },
    { immediate: true },
  )
}
