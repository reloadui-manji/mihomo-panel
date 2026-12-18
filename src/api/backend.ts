import { computed, reactive, watch } from 'vue'

/** One mihomo external-controller the panel can talk to. */
export interface Backend {
  /** Base URL of the external controller, e.g. http://127.0.0.1:9090 */
  url: string
  /** Value of `secret` in the mihomo config; empty when none is set. */
  secret: string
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
  if (index >= 0) {
    state.backends[index] = { url, secret: backend.secret }
    state.active = index
  } else {
    state.backends.push({ url, secret: backend.secret })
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
  if ((protocol === 'http:' || protocol === 'https:') && pathname.startsWith('/ui')) return origin
  return 'http://127.0.0.1:9090'
}
