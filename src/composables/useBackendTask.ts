import { onScopeDispose } from 'vue'
import { activeBackend } from '../api/backend'

/** Keep multi-request actions on the backend that started them. */
export function useBackendTask() {
  const backend = activeBackend.value ?? undefined
  const controller = new AbortController()
  onScopeDispose(() => controller.abort())
  const signal = controller.signal
  const current = () => !signal.aborted && backend === activeBackend.value
  return { backend, signal, current }
}
