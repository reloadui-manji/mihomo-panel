import { vi } from 'vitest'

export interface Call {
  method: string
  path: string
  search: URLSearchParams
  body: unknown
  headers: Record<string, string>
}

type Handler = (call: Call) => { status?: number; body?: unknown } | undefined

/** Replace global fetch with a fake mihomo controller and record every call. */
export function mockFetch(handler: Handler) {
  const calls: Call[] = []
  const fn = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input))
    const call: Call = {
      method: init.method ?? 'GET',
      path: decodeURIComponent(url.pathname),
      search: url.searchParams,
      body: init.body ? JSON.parse(String(init.body)) : undefined,
      headers: (init.headers ?? {}) as Record<string, string>,
    }
    calls.push(call)
    const result = handler(call) ?? { status: 204 }
    const status = result.status ?? 200
    const text = result.body === undefined ? '' : JSON.stringify(result.body)
    return new Response(status === 204 ? null : text, { status })
  })
  vi.stubGlobal('fetch', fn)
  return calls
}

/** Minimal WebSocket stand-in that tests can push frames through. */
export class FakeSocket {
  static instances: FakeSocket[] = []
  onopen: ((e: Event) => void) | null = null
  onmessage: ((e: { data: string }) => void) | null = null
  onclose: ((e: Event) => void) | null = null
  onerror: ((e: Event) => void) | null = null
  closed = false

  constructor(readonly url: string) {
    FakeSocket.instances.push(this)
    queueMicrotask(() => this.onopen?.(new Event('open')))
  }

  emit(data: unknown) {
    this.onmessage?.({ data: JSON.stringify(data) })
  }

  send() {}

  close() {
    this.closed = true
  }

  static last(path: string): FakeSocket {
    const found = [...FakeSocket.instances].reverse().find((s) => new URL(s.url).pathname === path)
    if (!found) throw new Error(`no socket for ${path}`)
    return found
  }
}

export function installFakeSocket() {
  FakeSocket.instances = []
  vi.stubGlobal('WebSocket', FakeSocket)
}
