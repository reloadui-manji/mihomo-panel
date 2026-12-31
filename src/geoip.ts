import { shallowRef } from 'vue'
import type { Connection } from './api/mihomo'
import databaseUrl from './assets/geoip.bin?url'
import coordinates from './assets/regions.json'
import { toast } from './composables/toast'

export interface Region {
  code: string
  name: string
  x: number
  y: number
}

const names = new Intl.DisplayNames('zh-CN', { type: 'region', style: 'short' })
const regions = new Map<string, Region>(Object.entries(coordinates).map(([code, [x, y]]) =>
  [code, { code, x, y, name: names.of(code) ?? code }],
))

// See scripts/update-geoip.mjs. Only the static database is shared between backends.
const RECORD = 18
const database = shallowRef<Uint8Array>()
let loading: Promise<void> | undefined

async function loadDatabase() {
  const response = await fetch(databaseUrl)
  if (!response.ok || !response.body) throw new Error('Missing IP database')
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'))
  const data = new Uint8Array(await new Response(stream).arrayBuffer())
  if (!data.length || data.length % RECORD) throw new Error('Invalid IP database')
  for (let i = RECORD; i < data.length; i += RECORD) {
    for (let j = i; j < i + 16; j++) data[j] ^= data[j - RECORD]
  }
  database.value = data
}

// The URL parser validates IPv6 and normalizes embedded IPv4, without a DNS query.
function addressBytes(ip: string) {
  if (!/^[\da-f:.]{2,45}$/i.test(ip)) return
  const literal = ip.includes(':') ? ip : `::ffff:${ip}`
  let host: string
  try {
    host = new URL(`http://[${literal}]`).hostname.slice(1, -1)
  } catch {
    return
  }
  const bytes = new Uint8Array(16)
  for (const [index, side] of host.split('::').entries()) {
    if (!side) continue
    const words = side.split(':')
    let i = index === 0 ? 0 : 16 - 2 * words.length
    for (const word of words) {
      const n = parseInt(word, 16)
      bytes[i++] = n >> 8
      bytes[i++] = n
    }
  }
  return bytes
}

function lookup(ip: string) {
  const key = addressBytes(ip)
  if (!key) return
  loading ??= loadDatabase().catch(() => {
    toast('离线 IP 库加载失败，仅显示内核提供的地区。刷新页面可重试。', 'error')
  })
  const data = database.value
  if (!data) return

  let low = 0
  let high = data.length / RECORD
  while (low < high) {
    const mid = (low + high) >>> 1
    const pos = mid * RECORD
    let i = 0
    while (i < 16 && data[pos + i] === key[i]) i++
    if (i === 16 || data[pos + i] < key[i]) low = mid + 1
    else high = mid
  }
  const end = low * RECORD
  if (end) return regions.get(String.fromCharCode(data[end - 2], data[end - 1]))
}

export function destinationIP(c: Connection) {
  // For a proxied connection remoteDestination can be the proxy itself.
  return c.metadata.destinationIP || (c.chains[0] === 'DIRECT' && c.metadata.remoteDestination) || ''
}

export function destinationRegion(c: Connection) {
  const codes = c.metadata.destinationGeoIP
  if (Array.isArray(codes)) {
    for (const code of codes) {
      const region = typeof code === 'string' && regions.get(code.toUpperCase())
      if (region) return region
    }
  }
  return lookup(destinationIP(c))
}
