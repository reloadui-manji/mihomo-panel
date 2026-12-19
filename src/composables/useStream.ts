import { onScopeDispose, ref, watch, type Ref } from 'vue'
import { activeBackend } from '../api/backend'
import { openStream } from '../api/client'
import type { StreamSocket } from '../api/native'

export type StreamStatus = 'connecting' | 'open' | 'closed'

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
      socket.onclose = null
      socket.onmessage = null
      socket.onerror = null
      socket.close()
      socket = null
    }
  }

  function connect() {
    close()
    if (document.hidden) {
      status.value = 'closed'
      return
    }
    if (disposed || !activeBackend.value) {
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
    }
    ws.onmessage = (event) => {
      try {
        onMessage(JSON.parse(event.data as string) as T)
      } catch {
        // Ignore frames that are not JSON.
      }
    }
    ws.onclose = () => {
      socket = null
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
    () => [activeBackend.value?.url, activeBackend.value?.secret, JSON.stringify(query?.value ?? {})],
    () => {
      attempt = 0
      connect()
    },
    { immediate: true },
  )

  function onVisibilityChange() {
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
