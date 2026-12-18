const UNITS = ['B', 'KB', 'MB', 'GB', 'TB']

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), UNITS.length - 1)
  const value = bytes / 1024 ** exponent
  return `${value >= 100 || exponent === 0 ? value.toFixed(0) : value.toFixed(1)} ${UNITS[exponent]}`
}

export function formatSpeed(bytesPerSecond: number): string {
  return `${formatBytes(bytesPerSecond)}/s`
}

export function formatDuration(since: string, now = Date.now()): string {
  const seconds = Math.max(0, Math.floor((now - new Date(since).getTime()) / 1000))
  if (seconds < 60) return `${seconds} 秒`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes} 分`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} 时 ${minutes % 60} 分`
  return `${Math.floor(hours / 24)} 天 ${hours % 24} 时`
}

/** CSS class for a latency value: 0 means untested or failed. */
/** Latency label: milliseconds, 超时 for a failed test (negative), 测速 when untested. */
export function delayText(delay: number | undefined): string {
  if (!delay) return '测速'
  return delay < 0 ? '超时' : `${delay} ms`
}

export function delayClass(delay: number | undefined): string {
  if (!delay) return 'delay-none'
  if (delay < 0) return 'delay-bad'
  if (delay < 200) return 'delay-good'
  if (delay < 500) return 'delay-ok'
  return 'delay-bad'
}

export function lastDelay(history: { delay: number }[] | undefined): number {
  return history?.length ? history[history.length - 1].delay : 0
}
