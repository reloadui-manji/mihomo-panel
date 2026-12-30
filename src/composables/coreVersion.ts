import { ref, watch } from 'vue'
import { activeBackend } from '../api/backend'
import { api } from '../api/mihomo'

/** Version of the mihomo core behind the active backend; empty when unreachable. */
export const coreVersion = ref('')

let sequence = 0

export function setCoreVersion(version: string) {
  sequence++
  coreVersion.value = version
}

/** Follow the active backend; call from the app shell's setup. */
export function watchCoreVersion(): void {
  watch(
    activeBackend,
    async (backend) => {
      setCoreVersion('')
      if (!backend) return
      const current = sequence
      try {
        const { version } = await api.version({ backend })
        if (current === sequence && backend === activeBackend.value) setCoreVersion(version)
      } catch {
        // Already cleared for this request. A newer result must stay intact.
      }
    },
    { immediate: true, deep: true },
  )
}
