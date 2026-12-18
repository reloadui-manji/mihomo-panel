import { activeBackend, type Backend } from './backend'

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

type Query = Record<string, string | number | boolean | undefined>

function buildUrl(base: string, path: string, query?: Query): string {
  const url = new URL(base + path)
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) url.searchParams.set(key, String(value))
    }
  }
  return url.toString()
}

function requireBackend(backend?: Backend | null): Backend {
  const target = backend ?? activeBackend.value
  if (!target) throw new ApiError('还没有配置 mihomo 后端', 0)
  return target
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  query?: Query
  body?: unknown
  /** Use this backend instead of the active one (e.g. to test a new one). */
  backend?: Backend
  signal?: AbortSignal
}

/** Call the mihomo REST API. Returns parsed JSON, or undefined for empty bodies. */
export async function request<T = unknown>(path: string, options: RequestOptions = {}): Promise<T> {
  const backend = requireBackend(options.backend)
  const headers: Record<string, string> = {}
  if (backend.secret) headers.Authorization = `Bearer ${backend.secret}`
  if (options.body !== undefined) headers['Content-Type'] = 'application/json'

  let response: Response
  try {
    response = await fetch(buildUrl(backend.url, path, options.query), {
      method: options.method ?? 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options.signal,
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    throw new ApiError(`无法连接到 ${backend.url}`, 0)
  }

  const text = await response.text()
  let data: unknown = undefined
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = text
    }
  }

  if (!response.ok) {
    const message =
      (typeof data === 'object' && data && 'message' in data && String(data.message)) ||
      (response.status === 401 ? '密钥不正确' : `请求失败（${response.status}）`)
    throw new ApiError(message, response.status)
  }
  return data as T
}

/** WebSocket URL for a streaming endpoint; mihomo accepts the secret as `token`. */
export function streamUrl(path: string, query?: Query, backend?: Backend | null): string {
  const target = requireBackend(backend)
  const url = new URL(buildUrl(target.url, path, query))
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  if (target.secret) url.searchParams.set('token', target.secret)
  return url.toString()
}
