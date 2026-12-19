import { effectScope, ref, shallowRef, watch, type EffectScope } from 'vue'
import { activeBackend } from '../api/backend'
import type { LogEntry, LogLevel } from '../api/mihomo'
import { useStream, type StreamStatus } from './useStream'

/**
 * mihomo only streams new log lines and keeps no history, so the panel
 * collects them for as long as it is open, not just while the logs page is
 * shown. Otherwise every visit to the page would start empty.
 */

export interface LogLine extends LogEntry {
  id: number
  time: string
}

export const MAX_LINES = 1000
/** How often new lines are handed to the page. */
const FLUSH_MS = 500
const LEVEL_KEY = 'mihomo-panel:log-level'

export const logLevel = ref<LogLevel>((localStorage.getItem(LEVEL_KEY) as LogLevel | null) ?? 'info')
watch(logLevel, (value) => localStorage.setItem(LEVEL_KEY, value))

// Plain (non-deep) state: log lines never change after they arrive.
export const logLines = shallowRef<LogLine[]>([])
export const logsPaused = ref(false)
export const logStatus = ref<StreamStatus>('closed')

// One formatter for every line: toLocaleTimeString() builds a new one each call.
const timeFormat = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
})

let nextId = 1
// At debug level mihomo can send hundreds of lines a second. Collect them and
// update the page at most a few times a second instead of once per line.
let pending: LogLine[] = []
let flushTimer: ReturnType<typeof setTimeout> | undefined

function flush() {
  flushTimer = undefined
  if (!pending.length) return
  const merged = pending.reverse().concat(logLines.value)
  pending = []
  if (merged.length > MAX_LINES) merged.length = MAX_LINES
  logLines.value = merged
}

function receive(entry: LogEntry) {
  if (logsPaused.value) return
  pending.push({ type: entry.type, payload: entry.payload, id: nextId++, time: timeFormat.format(Date.now()) })
  // During a flood only the newest MAX_LINES can ever be shown; drop the rest
  // now instead of holding them until the next flush.
  if (pending.length > MAX_LINES * 2) pending = pending.slice(-MAX_LINES)
  flushTimer ??= setTimeout(flush, FLUSH_MS)
}

export function clearLogs(): void {
  clearTimeout(flushTimer)
  flushTimer = undefined
  pending = []
  logLines.value = []
}

let scope: EffectScope | null = null

/** Start collecting logs from the active backend; safe to call repeatedly. */
export function startLogs(): void {
  if (scope) return
  scope = effectScope(true)
  scope.run(() => {
    const query = ref({ level: logLevel.value })
    watch(logLevel, (level) => (query.value = { level }))
    const { status } = useStream<LogEntry>('/logs', receive, query)
    watch(status, (value) => (logStatus.value = value), { immediate: true })
    // Lines from another backend would only confuse.
    watch(() => activeBackend.value?.url, clearLogs)
  })
}

/** Stop collecting and forget the lines (used by tests). */
export function stopLogs(): void {
  scope?.stop()
  scope = null
  clearLogs()
  logStatus.value = 'closed'
}
