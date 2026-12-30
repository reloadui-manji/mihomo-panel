import { Capacitor, registerPlugin } from '@capacitor/core'

/** Raw event from a native WebSocket. */
interface SocketEvent {
  id: string
  type: 'open' | 'message' | 'close'
  data?: string
  fingerprint?: string
  changed?: boolean
}

interface NativeRequest {
  url: string
  method: string
  headers: Record<string, string>
  body?: string
  fingerprint?: string
}

interface MihomoNetPlugin {
  request(options: NativeRequest & { id?: string }): Promise<{ status: number; body: string }>
  cancel(options: { id: string }): Promise<void>
  wsOpen(options: { id: string; url: string; fingerprint?: string }): Promise<void>
  wsClose(options: { id: string }): Promise<void>
  saveText(options: { text: string; filename: string; mimeType?: string }): Promise<{ saved: boolean }>
  addListener(event: 'ws', listener: (event: SocketEvent) => void): Promise<{ remove: () => Promise<void> }>
}

const MihomoNet = registerPlugin<MihomoNetPlugin>('MihomoNet')
let nextId = 0

/** True inside the Android app, where requests go through native code. */
export function isNativeApp(): boolean {
  return Capacitor.isNativePlatform()
}

/** The server's certificate is not trusted and its fingerprint was not confirmed. */
export class CertificateError extends Error {
  constructor(
    readonly fingerprint: string,
    /** A different fingerprint had been confirmed for this backend before. */
    readonly changed: boolean,
  ) {
    super(changed ? '证书和上次确认的不一样' : '证书不受信任')
    this.name = 'CertificateError'
  }
}

function asCertificateError(error: unknown): CertificateError | null {
  const e = error as { code?: string; data?: { fingerprint?: unknown; changed?: unknown } }
  if (e?.code === 'UNTRUSTED_CERT' && typeof e.data?.fingerprint === 'string') {
    return new CertificateError(e.data.fingerprint, e.data.changed === true)
  }
  return null
}

export async function nativeRequest(options: NativeRequest, signal?: AbortSignal): Promise<{ status: number; text: string }> {
  const id = `r${++nextId}`
  const cancel = () => void MihomoNet.cancel({ id })
  signal?.throwIfAborted()
  signal?.addEventListener('abort', cancel, { once: true })
  try {
    const { status, body } = await MihomoNet.request(signal ? { ...options, id } : options)
    return { status, text: body }
  } catch (error) {
    signal?.throwIfAborted()
    throw asCertificateError(error) ?? error
  } finally {
    signal?.removeEventListener('abort', cancel)
  }
}

/** The subset of WebSocket that the streams use. */
export interface StreamSocket {
  onopen: (() => void) | null
  onmessage: ((event: { data: unknown }) => void) | null
  onclose: ((error?: CertificateError) => void) | null
  close(): void
}

const sockets = new Map<string, NativeSocket>()
let listening: Promise<unknown> | null = null

function listen() {
  listening ??= MihomoNet.addListener('ws', (event) => {
    const socket = sockets.get(event.id)
    if (!socket) return
    if (event.type === 'open') socket.onopen?.()
    else if (event.type === 'message') socket.onmessage?.({ data: event.data })
    else {
      sockets.delete(event.id)
      socket.onclose?.(event.fingerprint ? new CertificateError(event.fingerprint, !!event.changed) : undefined)
    }
  })
  return listening
}

class NativeSocket implements StreamSocket {
  onopen: (() => void) | null = null
  onmessage: ((event: { data: unknown }) => void) | null = null
  onclose: StreamSocket['onclose'] = null
  private readonly id = `s${++nextId}`

  constructor(url: string, fingerprint?: string) {
    sockets.set(this.id, this)
    listen()
      .then(() => {
        if (sockets.has(this.id)) return MihomoNet.wsOpen({ id: this.id, url, fingerprint })
      })
      .catch(() => {
        if (sockets.delete(this.id)) this.onclose?.()
      })
  }

  close() {
    if (sockets.delete(this.id)) void MihomoNet.wsClose({ id: this.id })
  }
}

export function openNativeSocket(url: string, fingerprint?: string): StreamSocket {
  return new NativeSocket(url, fingerprint)
}

/** Let the user pick where to save a text file. Resolves false when cancelled. */
export async function saveNativeText(text: string, filename: string): Promise<boolean> {
  const { saved } = await MihomoNet.saveText({ text, filename, mimeType: 'application/json' })
  return saved
}
