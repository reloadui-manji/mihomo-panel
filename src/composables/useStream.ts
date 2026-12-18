import { onBeforeUnmount, ref, watch, type Ref } from 'vue'
import { activeBackend } from '../api/backend'
import { streamUrl } from '../api/client'

export type StreamStatus = 'connecting' | 'open' | 'closed'

/**
 * Subscribe to one of mihomo's WebSocket streams (/traffic, /memory, /logs,
 * /connections). Reconnects with backoff, follows backend switches and closes
 * when the component unmounts. `query` may be reactive (e.g. the log level).
 */
export function useStream<T>(
  path: string,
  onMessage: (data: T) => void,
  query: Readonly<Ref<Record<string, string | number | undefined>>> | null = null,
): { status: Ref<StreamStatus> } {
  const status = ref<StreamStatus>('connecting')
  let socket: WebSocket | null = null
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
    if (disposed || !activeBackend.value) {
      status.value = 'closed'
      return
    }
    status.value = 'connecting'
    let ws: WebSocket
    try {
      ws = new WebSocket(streamUrl(path, query?.value))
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
    if (disposed) return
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

  onBeforeUnmount(() => {
    disposed = true
    close()
  })

  return { status }
}
