import { request, type RequestOptions } from './client'

// ---- Types (only the fields the panel uses) ---------------------------------

export type Mode = 'rule' | 'global' | 'direct'
export type LogLevel = 'debug' | 'info' | 'warning' | 'error' | 'silent'

export interface Version {
  version: string
  meta?: boolean
}

export interface Configs {
  port?: number
  'socks-port'?: number
  'redir-port'?: number
  'tproxy-port'?: number
  'mixed-port'?: number
  'allow-lan'?: boolean
  'bind-address'?: string
  mode: Mode
  'log-level': LogLevel
  ipv6?: boolean
  tun?: { enable?: boolean; stack?: string; device?: string }
}

export interface DelayHistory {
  time: string
  delay: number
}

export interface Proxy {
  name: string
  type: string
  /** Selected member, for groups. */
  now?: string
  /** Members, for groups. */
  all?: string[]
  history: DelayHistory[]
  udp?: boolean
  alive?: boolean
  hidden?: boolean
  icon?: string
  testUrl?: string
}

export interface ProxyProvider {
  name: string
  type: string
  vehicleType: string
  proxies: Proxy[]
  updatedAt?: string
  subscriptionInfo?: { Upload?: number; Download?: number; Total?: number; Expire?: number }
}

export interface Rule {
  type: string
  payload: string
  proxy: string
  size?: number
}

export interface RuleProvider {
  name: string
  type: string
  vehicleType: string
  behavior: string
  ruleCount: number
  updatedAt?: string
}

export interface ConnectionMetadata {
  network: string
  type: string
  sourceIP: string
  destinationIP: string
  sourcePort: string
  destinationPort: string
  host: string
  sniffHost?: string
  process?: string
  processPath?: string
}

export interface Connection {
  id: string
  metadata: ConnectionMetadata
  upload: number
  download: number
  start: string
  chains: string[]
  rule: string
  rulePayload: string
}

export interface ConnectionsSnapshot {
  downloadTotal: number
  uploadTotal: number
  connections: Connection[] | null
  memory?: number
}

export interface Traffic {
  up: number
  down: number
}

export interface Memory {
  inuse: number
  oslimit: number
}

export interface LogEntry {
  type: string
  payload: string
}

export type UpgradeChannel = 'auto' | 'release' | 'alpha'

// ---- REST calls -------------------------------------------------------------

const enc = encodeURIComponent

export const api = {
  version: (options?: RequestOptions) => request<Version>('/version', options),

  configs: () => request<Configs>('/configs'),
  patchConfigs: (patch: Record<string, unknown>) =>
    request('/configs', { method: 'PATCH', body: patch }),
  /** Reload the config file mihomo was started with. */
  reloadConfigs: () =>
    request('/configs', { method: 'PUT', query: { force: true }, body: { path: '', payload: '' } }),
  updateGeo: () => request('/configs/geo', { method: 'POST', body: {} }),
  restart: () => request('/restart', { method: 'POST', body: {} }),
  /**
   * Download the newest core, replace the binary and restart. `auto` follows
   * the running build (alpha builds stay on alpha). mihomo answers before it
   * restarts, and with an error when the core is already the newest.
   */
  upgradeCore: (channel: UpgradeChannel, force = false) =>
    request<{ status?: string }>('/upgrade', {
      method: 'POST',
      query: { channel: channel === 'auto' ? undefined : channel, force: force || undefined },
      body: { path: '', payload: '' },
    }),
  flushFakeIP: () => request('/cache/fakeip/flush', { method: 'POST' }),
  flushDNS: () => request('/cache/dns/flush', { method: 'POST' }),

  proxies: () => request<{ proxies: Record<string, Proxy> }>('/proxies'),
  selectProxy: (group: string, name: string) =>
    request(`/proxies/${enc(group)}`, { method: 'PUT', body: { name } }),
  proxyDelay: (name: string, url: string, timeout: number) =>
    request<{ delay: number }>(`/proxies/${enc(name)}/delay`, { query: { url, timeout } }),
  groupDelay: (name: string, url: string, timeout: number) =>
    request<Record<string, number>>(`/group/${enc(name)}/delay`, { query: { url, timeout } }),

  proxyProviders: () => request<{ providers: Record<string, ProxyProvider> }>('/providers/proxies'),
  updateProxyProvider: (name: string) => request(`/providers/proxies/${enc(name)}`, { method: 'PUT' }),
  /** Re-download the panel from `external-ui-url` into the `external-ui` folder. */
  upgradeUI: () => request('/upgrade/ui', { method: 'POST' }),
  /** Latency of a node that comes from a proxy provider (subscription). */
  providerProxyDelay: (provider: string, name: string, url: string, timeout: number) =>
    request<{ delay: number }>(`/providers/proxies/${enc(provider)}/${enc(name)}/healthcheck`, {
      query: { url, timeout },
    }),
  healthcheckProxyProvider: (name: string) =>
    request(`/providers/proxies/${enc(name)}/healthcheck`),

  rules: () => request<{ rules: Rule[] }>('/rules'),
  ruleProviders: () => request<{ providers: Record<string, RuleProvider> }>('/providers/rules'),
  updateRuleProvider: (name: string) => request(`/providers/rules/${enc(name)}`, { method: 'PUT' }),

  closeConnection: (id: string) => request(`/connections/${enc(id)}`, { method: 'DELETE' }),
  closeAllConnections: () => request('/connections', { method: 'DELETE' }),
}
