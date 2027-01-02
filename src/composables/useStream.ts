import { onScopeDispose, ref, watch, type Ref } from 'vue'
import { activeBackend } from '../api/backend'
import { ApiCertificateError, openStream } from '../api/client'
import { CertificateError, type StreamSocket } from '../api/native'
import { browserCertHintUrl, recheckCertHint } from './coreVersion'
import { toast, toasts } from './toast'

export type StreamStatus = 'connecting' | 'open' | 'closed' | 'certificate'

/**
 * Subscribe to one of mihomo's WebSocket streams (/traffic, /memory, /logs,
 * /connections). Reconnects with backoff, follows backend switches, closes
 * while the browser tab is hidden (no work for a page nobody sees) and when the
 * component unmounts. `query` may be reactive (e.g. the log level).
 */
export function useStream<T>(
  path: string,
  onMessage: (data: T) => void,
  query: Readonly<Ref<Record<string, string | number | undefined>>> | null = null,
): { status: Ref<StreamStatus> } {
  const status = ref<StreamStatus>('connecting')
  let socket: StreamSocket | null = null
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  let attempt = 0
  let disposed = false

  function close() {
    clearTimeout(retryTimer)
    if (socket) {
      socket.onopen = null
      socket.onclose = null
      socket.onmessage = null
      socket.close()
      socket = null
    }
  }

  function connect() {
    close()
    const backend = activeBackend.value
    if (disposed || document.hidden || !backend) {
      status.value = 'closed'
      return
    }
    status.value = 'connecting'
    let ws: StreamSocket
    try {
      ws = openStream(path, query?.value)
    } catch {
      scheduleRetry()
      return
    }
    socket = ws
    ws.onopen = () => {
      attempt = 0
      status.value = 'open'
      if (browserCertHintUrl.value === backend.url) void recheckCertHint(backend.url)
    }
    ws.onmessage = (event) => {
      try {
        onMessage(JSON.parse(event.data as string) as T)
      } catch {
        // Ignore frames that are not JSON.
      }
    }
    ws.onclose = (error) => {
      socket = null
      if (error instanceof CertificateError) {
        status.value = 'certificate'
        const { message } = new ApiCertificateError(backend.url, error)
        if (!toasts.some((t) => t.text === message)) toast(message, 'error')
        return
      }
      scheduleRetry()
    }
  }

  function scheduleRetry() {
    status.value = 'closed'
    if (disposed || document.hidden) return
    const delay = Math.min(1000 * 2 ** attempt, 15000)
    attempt += 1
    retryTimer = setTimeout(connect, delay)
  }

  watch(
    [activeBackend, () => query?.value],
    ([backend], [previous]) => {
      if (status.value === 'certificate' && backend === previous) return
      attempt = 0
      connect()
    },
    { immediate: true, deep: true },
  )

  function onVisibilityChange() {
    if (status.value === 'certificate') return
    if (document.hidden) {
      close()
      status.value = 'closed'
    } else if (!socket) {
      attempt = 0
      connect()
    }
  }
  document.addEventListener('visibilitychange', onVisibilityChange)

  // Runs when the component unmounts, or when a detached effect scope stops.
  onScopeDispose(() => {
    disposed = true
    document.removeEventListener('visibilitychange', onVisibilityChange)
    close()
  })

  return { status }
}
