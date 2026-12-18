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
        return {
          backends: parsed.backends.filter((b) => typeof b?.url === 'string'),
          active: Number.isInteger(parsed.active) ? parsed.active : 0,
        }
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

export function normalizeUrl(url: string): string {
  let value = url.trim()
  if (!/^https?:\/\//i.test(value)) value = `http://${value}`
  return value.replace(/\/+$/, '')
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
  state.backends.splice(index, 1)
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
  const valid = list.filter(
    (b): b is Backend => typeof b?.url === 'string' && b.url.trim() !== '' && (b.secret === undefined || typeof b.secret === 'string'),
  )
  if (!valid.length) throw new Error('文件里没有可用的后端')
  const keep = state.backends[state.active]?.url
  for (const b of valid) {
    const url = normalizeUrl(b.url)
    const index = state.backends.findIndex((x) => x.url === url)
    const entry: Backend = { url, secret: b.secret ?? '' }
    if (typeof b.fingerprint === 'string' && b.fingerprint) entry.fingerprint = b.fingerprint
    if (index >= 0) state.backends[index] = entry
    else state.backends.push(entry)
  }
  const back = keep ? state.backends.findIndex((x) => x.url === keep) : -1
  state.active = back >= 0 ? back : 0
  return valid.length
}

/**
 * Read `?hostname=&port=&secret=` (the convention used by yacd and metacubexd)
 * from the page URL so a link can preconfigure the panel.
 */
export function backendFromLocation(): Backend | null {
  const params = new URLSearchParams(window.location.search)
  const hostname = params.get('hostname')
  if (!hostname) return null
  const port = params.get('port')
  const https = params.get('https') === 'true' || params.get('https') === '1'
  const url = `${https ? 'https' : 'http'}://${hostname}${port ? `:${port}` : ''}`
  return { url, secret: params.get('secret') ?? '' }
}

/** Best guess for the setup form: the page's own origin when served by mihomo. */
export function defaultBackendUrl(): string {
  const { protocol, origin, pathname } = window.location
  if ((protocol === 'http:' || protocol === 'https:') && pathname.startsWith('/ui') && !isNativeApp()) return origin
  return 'http://127.0.0.1:9090'
}
