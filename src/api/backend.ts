import { computed, reactive, watch } from 'vue'
import { isNativeApp } from './native'

/** One mihomo external-controller the panel can talk to. */
export interface Backend {
  /** Base URL of the external controller, e.g. http://127.0.0.1:9090 */
  url: string
  /** Value of `secret` in the mihomo config; empty when none is set. */
  secret: string
  /**
   * SHA-256 fingerprint of a certificate the user confirmed although the
   * system does not trust it. Only the Android app can use it.
   */
  fingerprint?: string
}

const STORAGE_KEY = 'mihomo-panel:backends'

interface StoredState {
  backends: Backend[]
  active: number
}

function load(): StoredState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as StoredState
      if (Array.isArray(parsed.backends)) {
        const entries = parsed.backends.map(readBackend)
        const backends = entries.filter((b) => b !== null)
        const selected = entries[parsed.active]
        return { backends, active: selected ? backends.indexOf(selected) : 0 }
      }
    }
  } catch {
    // Ignore broken storage and start fresh.
  }
  return { backends: [], active: 0 }
}

const state = reactive<StoredState>(load())

watch(
  state,
  (value) => localStorage.setItem(STORAGE_KEY, JSON.stringify(value)),
  { deep: true },
)

function validController(value: string): boolean {
  if (!/^https?:\/\/[^/]/i.test(value) || /[\s\\?#]/.test(value)) return false
  try {
    const parsed = new URL(value)
    return !parsed.username && !parsed.password
  } catch {
    return false
  }
}

export function normalizeUrl(url: string): string {
  let value = url.trim()
  if (!/^[a-z][\w+.-]*:\/\//i.test(value)) value = `http://${value}`
  if (!validController(value)) throw new Error('控制器地址无效，请填写 HTTP 或 HTTPS 地址')
  return value.replace(/\/+$/, '')
}

function readBackend(b: Partial<Backend>): Backend | null {
  if (typeof b?.url !== 'string' || (b.secret !== undefined && typeof b.secret !== 'string')) return null
  try {
    const entry: Backend = { url: normalizeUrl(b.url), secret: b.secret ?? '' }
    if (typeof b.fingerprint === 'string' && b.fingerprint) entry.fingerprint = b.fingerprint
    return entry
  } catch {
    return null
  }
}

export const backends = computed(() => state.backends)

export const activeIndex = computed(() => state.active)

export const activeBackend = computed<Backend | null>(
  () => state.backends[state.active] ?? null,
)

/** Add a backend (or update the one with the same URL) and make it active. */
export function saveBackend(backend: Backend): void {
  const url = normalizeUrl(backend.url)
  const index = state.backends.findIndex((b) => b.url === url)
  const entry: Backend = { url, secret: backend.secret }
  if (backend.fingerprint) entry.fingerprint = backend.fingerprint
  if (index >= 0) {
    state.backends[index] = entry
    state.active = index
  } else {
    state.backends.push(entry)
    state.active = state.backends.length - 1
  }
}

export function selectBackend(index: number): void {
  if (index >= 0 && index < state.backends.length) state.active = index
}

export function removeBackend(index: number): void {
  if (!Number.isInteger(index) || index < 0 || index >= state.backends.length) return
  state.backends.splice(index, 1)
  if (index < state.active) state.active--
  if (state.active >= state.backends.length) state.active = Math.max(0, state.backends.length - 1)
}

/** Backend list as a JSON file body (secrets included, in plain text). */
export function exportBackends(): string {
  const list = state.backends.map(({ url, secret, fingerprint }) =>
    fingerprint ? { url, secret, fingerprint } : { url, secret },
  )
  return JSON.stringify({ app: 'mihomo-panel', version: 1, backends: list }, null, 2)
}

/**
 * Add backends from an exported file. Existing ones with the same URL take
 * the imported secret; the active backend stays as it is. Returns how many
 * entries were read, or throws when the file isn't an export.
 */
export function importBackends(text: string): number {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('文件不是有效的 JSON')
  }
  const list = Array.isArray(data) ? data : (data as { backends?: unknown })?.backends
  if (!Array.isArray(list)) throw new Error('文件里没有后端列表')
  const valid = list.map(readBackend).filter((b) => b !== null)
  if (!valid.length) throw new Error('文件里没有可用的后端')
  for (const entry of valid) {
    const index = state.backends.findIndex((x) => x.url === entry.url)
    if (index >= 0) state.backends[index] = entry
    else state.backends.push(entry)
  }
  return valid.length
}

/**
 * Consume the link before Vue Router captures the URL as its history base.
 */
export function backendFromLocation(): Backend | null {
  const page = new URL(window.location.href)
  const params = page.searchParams
  const hostname = params.get('hostname')
  if (!params.has('hostname') && !params.has('secret')) return null
  const secret = params.get('secret') ?? ''
  const port = params.get('port')
  const https = params.get('https') === 'true' || params.get('https') === '1'
  for (const key of ['hostname', 'port', 'secret', 'https']) params.delete(key)
  window.history.replaceState(window.history.state, '', page.href)
  if (!hostname || /[\s/@\\?#]/.test(hostname) || (port && !/^\d+$/.test(port))) return null
  const url = `${https ? 'https' : 'http'}://${hostname}${port ? `:${port}` : ''}`
  if (!validController(url)) return null
  const known = state.backends.find((b) => b.url === url)
  return { ...known, url, secret }
}

/** Best guess for the setup form: the page's own origin when served by mihomo. */
export function defaultBackendUrl(): string {
  const { protocol, origin, pathname } = window.location
  if ((protocol === 'http:' || protocol === 'https:') && pathname.startsWith('/ui') && !isNativeApp()) return origin
  return 'http://127.0.0.1:9090'
}
