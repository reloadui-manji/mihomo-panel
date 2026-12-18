import { activeBackend, type Backend } from './backend'
import { CertificateError, isNativeApp, nativeRequest, openNativeSocket, type StreamSocket } from './native'

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

/** The backend's certificate needs the user's confirmation (Android app only). */
export class ApiCertificateError extends ApiError {
  readonly fingerprint: string
  readonly changed: boolean

  constructor(url: string, cause: CertificateError) {
    super(`${url} 的${cause.message}，请到「添加 / 管理」页重新连接并核对指纹`, 0)
    this.name = 'ApiCertificateError'
    this.fingerprint = cause.fingerprint
    this.changed = cause.changed
  }
}

function abortable<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise
  if (signal.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'))
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new DOMException('Aborted', 'AbortError'))
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort))
  })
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

  const url = buildUrl(backend.url, path, options.query)
  const method = options.method ?? 'GET'
  const body = options.body === undefined ? undefined : JSON.stringify(options.body)

  let status: number
  let text: string
  try {
    if (isNativeApp()) {
      ;({ status, text } = await abortable(
        nativeRequest({ url, method, headers, body, fingerprint: backend.fingerprint }),
        options.signal,
      ))
    } else {
      const response = await fetch(url, { method, headers, body, signal: options.signal })
      status = response.status
      text = await response.text()
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    if (error instanceof CertificateError) throw new ApiCertificateError(backend.url, error)
    throw new ApiError(`无法连接到 ${backend.url}`, 0)
  }

  let data: unknown = undefined
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = text
    }
  }

  if (status < 200 || status >= 300) {
    const message =
      (typeof data === 'object' && data && 'message' in data && String(data.message)) ||
      (status === 401 ? '密钥不正确' : `请求失败（${status}）`)
    throw new ApiError(message, status)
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

/** Open one of mihomo's WebSocket streams on the active backend. */
export function openStream(path: string, query?: Query): StreamSocket {
  const url = streamUrl(path, query)
  if (isNativeApp()) return openNativeSocket(url, activeBackend.value?.fingerprint)
  return new WebSocket(url) as unknown as StreamSocket
}
